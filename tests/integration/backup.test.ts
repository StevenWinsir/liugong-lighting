import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDatabaseUrl } from "@/config/env";
import { inquiries } from "@/db/schema";
import { createBackup, pruneBackups, restoreBackup, uploadBackup } from "@/server/backup";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { testCosPorts, testEnv } from "../support/env";
import { createStudio, resetDatabase } from "../support/factory";
import { submit } from "../support/inquiries";
import { cosServer } from "../support/integration";

/** 每日备份与恢复（R6-12、R6-T12）。使用真实的 pg_dump、pg_restore 和 openssl。 */
const databaseUrl = getDatabaseUrl();
const target = `${new URL(databaseUrl).pathname.slice(1)}_restore`;
let folder: string;
let certFile: string;
let keyFile: string;

async function onServer(...statements: string[]) {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}
const restoredClient = async () => {
  const url = new URL(databaseUrl);
  url.pathname = `/${target}`;
  const client = new Client({ connectionString: url.href });
  await client.connect();
  return client;
};

beforeAll(async () => {
  await cosServer.start();
  folder = await mkdtemp(join(tmpdir(), "liugong-backup-"));
  [certFile, keyFile] = [join(folder, "backup.crt"), join(folder, "backup.key")];
  const request = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=liugong-backup"];
  execFileSync("openssl", [...request, "-keyout", keyFile, "-out", certFile], { stdio: "ignore" });
});
beforeEach(async () => {
  await cosServer.reset();
  await resetDatabase();
  await createStudio();
  await onServer(`drop database if exists ${target}`, `create database ${target}`);
});
afterAll(async () => {
  await onServer(`drop database if exists ${target}`);
  await cosServer.stop();
  await closeBoss();
  await closeDb();
});

const backUp = (now?: Date) =>
  createBackup({ databaseUrl, certFile, directory: join(folder, "daily"), name: "liugong-test" }, now);
const restore = (file: string) => restoreBackup({ file, keyFile, databaseUrl, database: target });

describe("每日备份", () => {
  it("R6-T12 加密备份能恢复到新库，每张表行数一致，业务内容相同", async () => {
    await submit({ contactName: "备份里的联系人" });
    const { path, manifest } = await backUp();
    // 备份之后的写入不影响核对
    await submit({ contactName: "备份之后的联系人" });
    const content = await readFile(path);
    expect(content.length).toBe(manifest.size);
    for (const text of ["备份里的联系人", "PGDMP", "inquiries"]) expect(content.includes(text)).toBe(false);

    const report = await restore(path);
    expect(report.mismatches).toEqual([]);
    expect(report.tables).toBeGreaterThan(30);
    const client = await restoredClient();
    const { rows } = await client.query("select contact_name, number from inquiries");
    // 触发器也在：状态历史仍然不能删
    const deletion = await client.query("delete from status_history").catch((error: Error) => error);
    await client.end();
    expect(deletion).toBeInstanceOf(Error);
    const [current] = await getDb().select({ number: inquiries.number }).from(inquiries).orderBy(inquiries.createdAt).limit(1);
    expect(rows).toEqual([{ contact_name: "备份里的联系人", number: current!.number }]);
  });

  it("文件损坏、私钥不对时拒绝恢复", async () => {
    const { path } = await backUp();
    const original = await readFile(path);
    const damaged = Buffer.from(original);
    damaged[damaged.length - 1]! ^= 1;
    await writeFile(path, damaged);
    await expect(restore(path)).rejects.toThrow("已损坏");
    await writeFile(path, original);
    await writeFile(join(folder, "wrong.key"), execFileSync("openssl", ["genrsa", "2048"], { stdio: ["ignore", "pipe", "ignore"] }));
    await expect(
      restoreBackup({ file: path, keyFile: join(folder, "wrong.key"), databaseUrl, database: target }),
    ).rejects.toThrow(/检查私钥.*openssl/);
    // 什么都没有写进目标库，换上正确的私钥可以直接恢复
    expect((await restore(path)).mismatches).toEqual([]);
  });

  it("目标库不是空的时拒绝恢复", async () => {
    const { path } = await backUp();
    await restore(path);
    await expect(restore(path)).rejects.toThrow("不是空的");
    await expect(
      restoreBackup({ file: path, keyFile, databaseUrl, database: new URL(databaseUrl).pathname.slice(1) }),
    ).rejects.toThrow("不是空的");
  });

  it("恢复后行数对不上时逐表指出", async () => {
    const { path, manifestPath } = await backUp();
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.tables["public.users"] += 1;
    await writeFile(manifestPath, JSON.stringify(manifest));
    expect((await restore(path)).mismatches).toEqual([expect.stringMatching(/^public\.users：备份时 \d+，恢复后 \d+$/)]);
  });

  it("传到异地桶；密钥不对时报错且不带签名", async () => {
    const backup = await backUp(new Date("2027-01-05T18:00:00Z"));
    const bucket = {
      secretId: testEnv.COS_SECRET_ID,
      secretKey: testEnv.COS_SECRET_KEY,
      region: testEnv.COS_REGION,
      bucket: testEnv.COS_PRIVATE_BUCKET,
      local: `127.0.0.1:${testCosPorts.private}`,
    };
    const key = await uploadBackup(bucket, "production/database", backup);
    expect(key).toBe("production/database/2027-01/liugong-test-20270105T180000Z.dump.cms");
    expect((await cosServer.keys("private")).sort()).toEqual([key, `${key}.json`]);
    await expect(uploadBackup({ ...bucket, secretKey: "wrong-key" }, "x", backup)).rejects.toThrow(
      /^备份没有传到异地桶：\w+（403）$/,
    );
  });

  it("数据库连不上或证书不对时失败，不留下半个文件", async () => {
    const directory = join(folder, "failed");
    const options = { databaseUrl, certFile: keyFile, directory, name: "x" };
    await expect(createBackup(options)).rejects.toThrow("openssl");
    await expect(createBackup({ ...options, databaseUrl: "postgresql://x:y@127.0.0.1:1/x" })).rejects.toThrow();
    expect(await readdir(directory)).toEqual([]);
  });

  it("本机只保留 30 天，最新的一份始终保留", async () => {
    const directory = join(folder, "prune");
    const make = (now: string) => createBackup({ databaseUrl, certFile, directory, name: "x" }, new Date(now));
    const [old, recent] = [await make("2027-01-01T00:00:00Z"), await make("2027-01-20T00:00:00Z")];
    for (const [{ path }, day] of [[old, "2027-01-01"], [recent, "2027-01-20"]] as const) {
      await utimes(path, new Date(day), new Date(day));
    }
    expect(await pruneBackups(directory, Date.parse("2027-02-10"))).toEqual([old.manifest.file]);
    expect(await pruneBackups(directory, Date.parse("2028-01-01"))).toEqual([]);
    expect((await readdir(directory)).sort()).toEqual([recent.manifest.file, `${recent.manifest.file}.json`]);
  });

  it("每半小时一份：近两天全留，更早每天只留第一份（R8-T8）", async () => {
    const directory = join(folder, "half-hourly");
    const now = Date.parse("2027-03-10T12:00:00Z");
    await mkdir(directory);
    const names: string[] = [];
    for (let time = now - 40 * 86_400_000; time <= now; time += 1_800_000) {
      const name = `x-${new Date(time).toISOString().replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "")}.dump.cms`;
      await writeFile(join(directory, name), "");
      await utimes(join(directory, name), new Date(time), new Date(time));
      names.push(name);
    }
    await pruneBackups(directory, now);
    const kept = (await readdir(directory)).sort();
    expect(kept.slice(-97)).toEqual(names.slice(-97)); // 48 小时，头尾各算一份
    const daily = kept.slice(0, -97);
    expect(daily).toHaveLength(28);
    expect(daily.every((name) => name.endsWith("T000000Z.dump.cms"))).toBe(true);
    expect(await pruneBackups(directory, now)).toEqual([]);
  });
});
