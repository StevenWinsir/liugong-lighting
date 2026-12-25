import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "pg";
import { backupPolicy } from "@/config/backup";
import { countRows, type TableCounts } from "./counts";
import { pipeline, postgresEnv } from "./process";

/** 与备份文件放在一起的说明，恢复后据此核对数据是否完整。不含业务内容。 */
export type BackupManifest = {
  createdAt: string;
  file: string;
  size: number;
  sha256: string;
  serverVersion: string;
  /** 每张表的行数，与备份内容取自同一时刻 */
  tables: TableCounts;
};
export type Backup = { path: string; manifestPath: string; manifest: BackupManifest };

const SUFFIX = ".dump.cms";

/**
 * 导出整个数据库并加密到一个文件。用证书加密，服务器上没有私钥，
 * 拿到备份文件或服务器的人都解不开（handoff 20.6）。
 */
export async function createBackup(
  { databaseUrl, certFile, directory, name }: { databaseUrl: string; certFile: string; directory: string; name: string },
  now = new Date(),
): Promise<Backup> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "");
  const file = `${name}-${stamp}${SUFFIX}`;
  const path = join(directory, file);
  const partial = `${path}.partial`;
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    // 导出和数行数共用一个快照，备份期间有人写入也对得上
    await client.query("begin transaction isolation level repeatable read read only");
    const { rows } = await client.query<{ snapshot: string; version: string }>(
      "select pg_export_snapshot() as snapshot, current_setting('server_version') as version",
    );
    const { snapshot, version } = rows[0]!;
    const tables = await countRows(client);
    await pipeline(
      [
        {
          command: "pg_dump",
          args: ["--format=custom", `--snapshot=${snapshot}`],
          env: postgresEnv(databaseUrl),
        },
        {
          command: "openssl",
          args: ["cms", "-encrypt", "-binary", "-stream", "-aes-256-gcm", "-outform", "DER", certFile],
        },
      ],
      { output: createWriteStream(partial, { mode: 0o600 }) },
    );
    await rename(partial, path);
    const manifest: BackupManifest = {
      createdAt: now.toISOString(),
      file,
      size: (await stat(path)).size,
      sha256: await sha256(path),
      serverVersion: version,
      tables,
    };
    const manifestPath = `${path}.json`;
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
    return { path, manifestPath, manifest };
  } finally {
    await rm(partial, { force: true });
    await client.end();
  }
}

export async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/**
 * 清理本机的备份：近两天的全留，更早的每天只留第一份，满 30 天的删除。
 * 最新的一份无论多旧都保留。返回删除的文件名。
 */
export async function pruneBackups(directory: string, now = Date.now()): Promise<string[]> {
  const files = (await readdir(directory)).filter((name) => name.endsWith(SUFFIX)).sort();
  const removed: string[] = [];
  const days = new Set<string>();
  for (const name of files.slice(0, -1)) {
    const { mtime } = await stat(join(directory, name));
    const age = now - mtime.getTime();
    const day = mtime.toISOString().slice(0, 10);
    const firstOfDay = !days.has(day);
    days.add(day);
    if (age <= backupPolicy.localKeepAllHours * 3_600_000) continue;
    if (firstOfDay && age <= backupPolicy.localKeepDays * 86_400_000) continue;
    await rm(join(directory, name));
    await rm(join(directory, `${name}.json`), { force: true });
    removed.push(name);
  }
  return removed;
}
