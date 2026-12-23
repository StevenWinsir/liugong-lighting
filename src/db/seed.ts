import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Env } from "@/config/env";
import { siteSettingDefinitions } from "@/config/site-settings";
import { siteSettings } from "./schema";

type SeedDatabase = Pick<NodePgDatabase<Record<string, unknown>>, "insert">;

/** 基础数据：站点设置默认值。可在生产重复执行，不覆盖已有内容。返回新写入的条数。 */
export async function seedBaseData(db: SeedDatabase): Promise<number> {
  const rows = Object.entries(siteSettingDefinitions).flatMap(([group, entries]) =>
    Object.entries(entries).map(([key, { defaultValue }]) => ({ group, key, value: defaultValue })),
  );
  const inserted = await db
    .insert(siteSettings)
    .values(rows)
    .onConflictDoNothing()
    .returning({ key: siteSettings.key });
  return inserted.length;
}

/** 演示用的站点设置。号码与地址均为虚构。 */
const demoSettings = [
  { group: "contact", key: "phone", value: "400-000-0000" },
  { group: "contact", key: "address", value: "演示地址：示例市示例路 1 号" },
];

/** 演示数据：只用于本机和测试环境，会覆盖同名设置。作品、询单等演示数据随各轮建表加入。 */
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
