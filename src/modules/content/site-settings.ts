import { resolveSiteSettings, type SiteSettings } from "@/config/site-settings";
import { siteSettings } from "@/db/schema";
import { getDb } from "@/server/db";
import { getLogger } from "@/server/logger";

export async function getSiteSettings(): Promise<SiteSettings> {
  const rows = await getDb()
    .select({ group: siteSettings.group, key: siteSettings.key, value: siteSettings.value })
    .from(siteSettings);
  const { settings, ignored } = resolveSiteSettings(rows);
  if (ignored.length > 0) {
    getLogger().warn({ keys: ignored }, "站点设置的内容不合格，已改用默认值");
  }
  return settings;
}
