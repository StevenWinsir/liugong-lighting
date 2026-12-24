import { and, eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Env } from "@/config/env";
import { defaultFaqs, defaultServices } from "@/config/default-content";
import { siteSettingDefinitions } from "@/config/site-settings";
import { faqs, services, siteSettings, users } from "./schema";

type SeedDatabase = Pick<NodePgDatabase<Record<string, unknown>>, "insert" | "update">;

/** 基础数据：站点设置默认值、服务项、常见问题。可在生产重复执行，不覆盖已有内容。返回新写入的条数。 */
export async function seedBaseData(db: SeedDatabase): Promise<number> {
  const settingRows = Object.entries(siteSettingDefinitions).flatMap(([group, entries]) =>
    Object.entries(entries).map(([key, { defaultValue }]) => ({ group, key, value: defaultValue })),
  );
  const serviceRows = Object.values(defaultServices).map((service, index) => ({
    slug: service.slug,
    name: service.name,
    summary: service.summary,
    body: service.body,
    receives: [...service.receives],
    suitableFor: [...service.suitableFor],
    materials: [...service.materials],
    duration: service.duration,
    sortOrder: index,
    isPublished: true,
  }));
  const faqRows = defaultFaqs.map((faq, index) => ({
    seedKey: faq.id,
    question: faq.title,
    answer: faq.content,
    sortOrder: index,
    isPublished: true,
  }));

  const inserted = [
    await db
      .insert(siteSettings)
      .values(settingRows)
      .onConflictDoNothing()
      .returning({ key: siteSettings.key }),
    await db
      .insert(services)
      .values(serviceRows)
      .onConflictDoNothing()
      .returning({ key: services.slug }),
    await db.insert(faqs).values(faqRows).onConflictDoNothing().returning({ key: faqs.seedKey }),
  ];
  return inserted.flat().length + (await fillServiceDetails(db));
}

/** R5 之前写入的服务项没有适用情况等栏目。四项都空着的补上建议文案，改过的不动。返回补了几条。 */
async function fillServiceDetails(db: SeedDatabase): Promise<number> {
  let filled = 0;
  for (const { slug, body, suitableFor, materials, duration } of Object.values(defaultServices)) {
    const rows = await db
      .update(services)
      .set({ body, suitableFor: [...suitableFor], materials: [...materials], duration })
      .where(
        and(
          eq(services.slug, slug),
          eq(services.body, ""),
          eq(services.duration, ""),
          sql`cardinality(${services.suitableFor}) = 0`,
          sql`cardinality(${services.materials}) = 0`,
        ),
      )
      .returning({ slug: services.slug });
    filled += rows.length;
  }
  return filled;
}

/** 演示用的站点设置。号码与地址均为虚构。 */
const demoSettings = [
  { group: "contact", key: "phone", value: "400-000-0000" },
  { group: "contact", key: "address", value: "演示地址：某市某区某路 1 号" },
];

/** 演示数据：只用于本机和测试环境，会覆盖同名设置。演示作品在 demo/works，由 db:seed:demo 录入。 */
export async function seedDemoData(db: SeedDatabase, appEnv: Env["APP_ENV"]): Promise<number> {
  if (appEnv === "production") throw new Error("检测到生产环境，拒绝写入演示数据");
  await db
    .insert(siteSettings)
    .values(demoSettings)
    .onConflictDoUpdate({
      target: [siteSettings.group, siteSettings.key],
      set: { value: sql`excluded.value`, updatedAt: sql`now()` },
    });
  return demoSettings.length;
}

/**
 * 演示作品的审核人。素材和评分必须有审核人，而演示数据不能记在真人名下，
 * 所以建一个已停用、没有密码、不能登录的账号。返回它的编号。
 */
export async function seedDemoReviewer(db: SeedDatabase, appEnv: Env["APP_ENV"]): Promise<string> {
  if (appEnv === "production") throw new Error("检测到生产环境，拒绝写入演示数据");
  const [user] = await db
    .insert(users)
    .values({
      email: "demo-reviewer@demo.invalid",
      name: "演示数据审核人",
      role: "designer",
      disabledAt: sql`now()`,
    })
    .onConflictDoUpdate({ target: users.email, set: { disabledAt: sql`now()` } })
    .returning({ id: users.id });
  return user!.id;
}
