import { and, eq, inArray, like, notLike, sql } from "drizzle-orm";
import { z } from "zod";
import { cacheTags } from "@/config/cache";
import { faqs, services, siteSettings, workAuthorizations, works } from "@/db/schema";
import { seedBaseData, seedDemoData, seedDemoReviewer } from "@/db/seed";
import { importWork, prepareWorks, refreshAuthorizedWorks } from "@/modules/content";
import { getDb } from "@/server/db";
import { refreshWebCache } from "@/server/internal-api";
import { prepareProject } from "./e2e-projects";
import { importWorks, realProject } from "./works";

/** 端到端测试用的官网内容：基础数据、演示设置和仓库里的六套演示作品。 */
export async function prepareSite(): Promise<void> {
  await resetSite();
  const reviewerId = await seedDemoReviewer(getDb(), "development");
  const uploaded = new Map();
  for (const work of await prepareWorks("demo/works")) await importWork(work, { reviewerId, uploaded });
  await dropPendingRefresh();
}

/** 服务项、常见问题和站点设置恢复为初始内容 */
async function resetSite(): Promise<void> {
  for (const table of [siteSettings, services, faqs]) await getDb().delete(table);
  await seedBaseData(getDb());
  await seedDemoData(getDb(), "development");
  await getDb()
    .update(siteSettings)
    .set({ value: "网站作品分为真实项目和设计作品两类。\n设计作品展示我们的设计深度，没有真实客户。" })
    .where(and(eq(siteSettings.group, "works"), eq(siteSettings.key, "statement")));
}

/** 录入会排一个刷新任务。测试自己决定什么时候刷新，去掉它，免得在别的用例中途执行。 */
const dropPendingRefresh = () =>
  getDb().execute(sql`delete from pgboss.job where name = 'cacheRefresh' and state = 'created'`);

const slugs = z.object({ slugs: z.array(z.string()) });

/**
 * 测试可以要求的内容改动。只改数据库，不刷新缓存；
 * 刷新由用例另外发起，这样才能分清“改了数据”和“刷新了缓存”各自的效果。
 */
export const contentActions: Record<string, (body: unknown) => Promise<unknown>> = {
  async refresh(body) {
    const { all, tags } = z.object({ all: z.boolean().optional(), tags: z.array(z.string()).optional() }).parse(body);
    if (!all) return refreshWebCache(tags ?? []);
    const rows = await getDb().select({ slug: works.slug }).from(works);
    const fixed = Object.values(cacheTags).filter((tag) => typeof tag === "string");
    return refreshWebCache([...fixed, ...rows.map(({ slug }) => cacheTags.work(slug))]);
  },
  /** 准备好报价或项目，返回各编号 */
  project: prepareProject,
  /** 录入真实项目，授权今天有效 */
  async "add-real-projects"(body) {
    const reviewerId = await seedDemoReviewer(getDb(), "development");
    await importWorks(reviewerId, ...slugs.parse(body).slugs.map((slug) => realProject(slug)));
    await dropPendingRefresh();
  },
  /** 授权昨天到期 */
  async "expire-authorizations"(body) {
    for (const slug of slugs.parse(body).slugs) {
      const [work] = await getDb().select({ id: works.id }).from(works).where(eq(works.slug, slug));
      await getDb()
        .update(workAuthorizations)
        .set({ validUntil: sql`(now() at time zone 'Asia/Shanghai')::date - 1` })
        .where(eq(workAuthorizations.workId, work!.id));
    }
  },
  /** 每天零点过后执行的任务 */
  "daily-refresh": () => refreshAuthorizedWorks(),
  async "rename-work"(body) {
    const { from, to } = z.object({ from: z.string(), to: z.string() }).parse(body);
    await getDb().update(works).set({ slug: to, previousSlugs: [from] }).where(eq(works.slug, from));
  },
  async "edit-service"(body) {
    const { slug, summary } = z.object({ slug: z.string(), summary: z.string() }).parse(body);
    await getDb().update(services).set({ summary }).where(eq(services.slug, slug));
  },
  async "edit-work"(body) {
    const { slug, summary } = z.object({ slug: z.string(), summary: z.string() }).parse(body);
    await getDb().update(works).set({ summary }).where(eq(works.slug, slug));
  },
  /** 清空公开的作品：全部改为不发布，效果与没有作品相同 */
  async "hide-all-works"() {
    await getDb().update(works).set({ isPublished: false });
  },
  /** 撤掉在后台新增的作品，服务项、常见问题和设置恢复原样 */
  async "restore-site"() {
    await resetSite();
    const demo = getDb().select({ id: works.id }).from(works).where(like(works.title, "后台新增%"));
    await getDb().update(works).set({ isPublished: false }).where(inArray(works.id, demo));
  },
  /** 恢复为六套演示作品 */
  async "restore-works"() {
    await getDb().update(works).set({ isPublished: true }).where(and(eq(works.type, "design_work"), notLike(works.title, "后台新增%")));
    await getDb()
      .update(works)
      .set({ isPublished: false })
      .where(eq(works.type, "real_project"));
  },
};
