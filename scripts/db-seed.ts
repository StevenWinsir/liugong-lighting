import { seedBaseData } from "@/db/seed";
import { closeDb, getDb } from "@/server/db";

try {
  const count = await seedBaseData(getDb());
  console.log(`基础数据完成，新写入 ${count} 条站点设置`);
} finally {
  await closeDb();
}
