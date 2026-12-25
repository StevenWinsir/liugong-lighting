import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { getDatabaseUrl } from "@/config/env";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { createUser, resetDatabase } from "../support/factory";

/**
 * 造性能测试数据（R8-09）：npx tsx tests/performance/seed.ts
 * 先清空再写入，所以只允许名称以 _test 结尾的库。
 */
if (!new URL(getDatabaseUrl()).pathname.endsWith("_test")) throw new Error("只允许在名称以 _test 结尾的库中执行");

const startedAt = Date.now();
try {
  await resetDatabase();
  await createUser({ email: "admin@example.com", role: "admin", name: "负责人", twoFactorEnabled: true });
  for (let index = 1; index <= 4; index += 1) {
    await createUser({ email: `designer${index}@example.com`, role: "designer", name: `设计师${index}` });
  }
  const statements = await readFile(join(import.meta.dirname, "seed.sql"), "utf8");
  // 临时表只在同一个连接里可见，整份放进一个事务
  await getDb().transaction((tx) => tx.execute(sql.raw(statements)));
  const { rows } = await getDb().execute<{ name: string; total: string }>(sql`
    select relname as name, n_live_tup as total from pg_stat_user_tables where schemaname = 'public' and n_live_tup > 0 order by 2 desc`);
  console.log(rows.map(({ name, total }) => `${name.padEnd(28)}${total}`).join("\n"));
  console.log(`用时 ${Math.round((Date.now() - startedAt) / 1000)} 秒`);
} finally {
  await closeBoss();
  await closeDb();
}
