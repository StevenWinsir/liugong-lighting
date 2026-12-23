import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, getDb } from "@/server/db";

try {
  await migrate(getDb(), { migrationsFolder: "src/db/migrations" });
  console.log("数据库迁移完成");
} finally {
  await closeDb();
}
