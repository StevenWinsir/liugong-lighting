import { and, eq } from "drizzle-orm";
import { cacheTags } from "@/config/cache";
import { works } from "@/db/schema";
import { getDb } from "@/server/db";
import { refreshWebCache } from "@/server/internal-api";

/** 内部刷新接口一次最多接收的标签数以内。 */
const BATCH = 50;

/**
 * 每天零点过后执行：授权是按日期到期的，没有人修改内容，缓存不会自己失效，
 * 所以把真实项目相关的页面全部刷新一遍，到期的随之停止公开（R5-T4）。
 */
export async function refreshAuthorizedWorks(): Promise<void> {
  const rows = await getDb()
    .select({ slug: works.slug })
    .from(works)
    .where(and(eq(works.type, "real_project"), eq(works.isPublished, true)));
  const tags = [cacheTags.works, ...rows.map(({ slug }) => cacheTags.work(slug))];
  for (let i = 0; i < tags.length; i += BATCH) await refreshWebCache(tags.slice(i, i + BATCH));
}
