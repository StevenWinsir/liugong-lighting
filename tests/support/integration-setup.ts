import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { getDatabaseUrl } from "@/config/env";

/** 集成测试前：确认连接的是测试库，再执行全部迁移。 */
export default async function setup(): Promise<void> {
  const url = getDatabaseUrl();
  const database = new URL(url).pathname.slice(1);
  if (!database.endsWith("_test")) {
    throw new Error(`集成测试会清空数据，只允许使用名称以 _test 结尾的数据库，当前为 ${database}`);
  }
  const pool = new Pool({ connectionString: url });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "src/db/migrations" });
  } finally {
    await pool.end();
  }
}
