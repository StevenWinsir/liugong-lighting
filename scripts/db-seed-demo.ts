import { join } from "node:path";
import { getEnv } from "@/config/env";
import { seedDemoData, seedDemoReviewer } from "@/db/seed";
import { importWork, prepareWorks, type UploadedFiles } from "@/modules/content";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";

/** 演示作品的文字取自 handoff 9.4，图片全是占位图。录入前要先启动 COS 替身。 */
const demoWorks = join(import.meta.dirname, "../demo/works");

try {
  const { APP_ENV } = getEnv();
  const count = await seedDemoData(getDb(), APP_ENV);
  console.log(`写入 ${count} 条站点设置`);
  const reviewerId = await seedDemoReviewer(getDb(), APP_ENV);
  const uploaded: UploadedFiles = new Map();
  for (const work of await prepareWorks(demoWorks)) {
    await importWork(work, { reviewerId, uploaded });
    console.log(`录入演示作品：${work.manifest.title}`);
  }
  console.log("演示数据完成");
} finally {
  await closeBoss();
  await closeDb();
}
