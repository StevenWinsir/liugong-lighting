import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, getDb } from "@/server/db";
import { installJobs } from "@/server/jobs";

try {
  await migrate(getDb(), { migrationsFolder: "src/db/migrations" });
  await installJobs();
  console.log("数据库迁移完成");
} finally {
  await closeDb();
}
