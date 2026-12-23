import { getEnv } from "@/config/env";
import { seedDemoData } from "@/db/seed";
import { closeDb, getDb } from "@/server/db";

try {
  const count = await seedDemoData(getDb(), getEnv().APP_ENV);
  console.log(`演示数据完成，写入 ${count} 条站点设置`);
} finally {
  await closeDb();
}
