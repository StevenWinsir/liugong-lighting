import { setTimeout as wait } from "node:timers/promises";
import { and, eq } from "drizzle-orm";
import { cacheTags, startupRefresh } from "@/config/cache";
import { works } from "@/db/schema";
import { getDb } from "@/server/db";
import { refreshWebCache } from "@/server/internal-api";
import { getLogger } from "@/server/logger";

/** 内部刷新接口一次最多接收的标签数以内。 */
const BATCH = 50;

async function refreshInBatches(tags: readonly string[]): Promise<void> {
  for (let i = 0; i < tags.length; i += BATCH) await refreshWebCache(tags.slice(i, i + BATCH));
}

/**
 * 每天零点过后执行：授权是按日期到期的，没有人修改内容，缓存不会自己失效，
 * 所以把真实项目相关的页面全部刷新一遍，到期的随之停止公开（R5-T4）。
 */
export async function refreshAuthorizedWorks(): Promise<void> {
  const rows = await getDb()
    .select({ slug: works.slug })
    .from(works)
    .where(and(eq(works.type, "real_project"), eq(works.isPublished, true)));
  await refreshInBatches([cacheTags.works, ...rows.map(({ slug }) => cacheTags.work(slug))]);
}

/**
 * 刷新全部公开内容。安装包在 GitHub 上用临时数据库构建，页面里是初始内容，
 * 网站启动后要换成真实数据库里的（决定 0010）。
 * 先查数据库再刷新：数据库连不上时在这里就失败，已生成的页面仍可访问。
 */
export async function refreshPublicContent(): Promise<void> {
  const rows = await getDb().select({ slug: works.slug }).from(works);
  const { siteSettings, services, faqs } = cacheTags;
  await refreshInBatches([
    siteSettings,
    services,
    faqs,
    cacheTags.works,
    ...rows.map(({ slug }) => cacheTags.work(slug)),
  ]);
}

/** 网站启动时在后台执行，不耽误启动。网站开始监听之前、数据库恢复之前都会失败，隔一会儿再试。 */
export async function refreshAfterStartup(): Promise<void> {
  const { maxAttempts, retryMs } = startupRefresh;
  for (let attempt = 1; ; attempt += 1) {
    try {
      await refreshPublicContent();
      getLogger().info({ attempt }, "启动后已刷新官网内容");
      return;
    } catch (error) {
      if (attempt >= maxAttempts) {
        getLogger().error({ err: error, attempt }, "启动后刷新官网内容失败，页面最多一小时后自动更新");
        return;
      }
      if (attempt === 2) getLogger().warn({ err: error }, "启动后刷新官网内容没有成功，继续重试");
      await wait(retryMs, undefined, { ref: false });
    }
  }
}
