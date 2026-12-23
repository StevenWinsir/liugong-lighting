import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { siteSettingDefinitions } from "@/config/site-settings";
import { siteSettings } from "./schema";

/** 基础数据：站点设置默认值。可在生产重复执行，不覆盖已有内容。返回新写入的条数。 */
export async function seedBaseData(
  db: Pick<NodePgDatabase<Record<string, unknown>>, "insert">,
): Promise<number> {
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
