import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { z } from "zod";
import { countRows } from "./counts";
import { sha256 } from "./create";
import { pipeline, postgresEnv } from "./process";

const manifestSchema = z.object({
  createdAt: z.string(),
  sha256: z.string(),
  tables: z.record(z.string(), z.number()),
});

export type RestoreReport = {
  createdAt: string;
  seconds: number;
  tables: number;
  rows: number;
  /** 行数与备份时不一致的表，为空表示完整 */
  mismatches: string[];
};

/** 恢复到同一台数据库服务器上的一个空库，并逐表核对行数。不会动正在使用的库。 */
export async function restoreBackup({
  file,
  keyFile,
  databaseUrl,
  database,
}: {
  file: string;
  keyFile: string;
  databaseUrl: string;
  database: string;
}): Promise<RestoreReport> {
  const manifest = manifestSchema.parse(JSON.parse(await readFile(`${file}.json`, "utf8")));
  if ((await sha256(file)) !== manifest.sha256) throw new Error("备份文件已损坏，校验值与说明不一致");
  const url = new URL(databaseUrl);
  url.pathname = `/${encodeURIComponent(database)}`;
  await assertEmpty(url.href);

  const startedAt = Date.now();
  const decrypt = { command: "openssl", args: ["cms", "-decrypt", "-binary", "-inform", "DER", "-inkey", keyFile] };
  // 先完整解密一遍，不写数据库。私钥不对时 openssl 会先吐出乱码、最后才报错，
  // 直接接上 pg_restore 就可能先看到它的报错，看不出是私钥的问题
  await pipeline([decrypt], { input: createReadStream(file) }).catch((error: Error) => {
    throw new Error(`备份无法解密，请检查私钥是否与备份用的证书是一对。${error.message}`);
  });
  await pipeline(
    [
      decrypt,
      {
        command: "pg_restore",
        args: ["--no-owner", "--no-privileges", "--exit-on-error", `--dbname=${database}`],
        env: postgresEnv(databaseUrl, database),
      },
    ],
    { input: createReadStream(file) },
  );
  const seconds = Math.round((Date.now() - startedAt) / 100) / 10;

  const restored = await withClient(url.href, countRows);
  const names = [...new Set([...Object.keys(manifest.tables), ...Object.keys(restored)])].sort();
  const mismatches = names
    .filter((name) => manifest.tables[name] !== restored[name])
    .map((name) => `${name}：备份时 ${manifest.tables[name] ?? "没有这张表"}，恢复后 ${restored[name] ?? "没有这张表"}`);
  const rows = Object.values(restored).reduce((sum, value) => sum + value, 0);
  return { createdAt: manifest.createdAt, seconds, tables: Object.keys(restored).length, rows, mismatches };
}

async function withClient<T>(connectionString: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function assertEmpty(connectionString: string): Promise<void> {
  const counts = await withClient(connectionString, countRows);
  if (Object.keys(counts).length > 0) throw new Error("目标库不是空的，拒绝写入。请新建一个空库再恢复。");
}
