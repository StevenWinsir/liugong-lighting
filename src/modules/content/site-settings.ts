import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { site } from "@/config/site";
import { resolveSiteSettings, type SiteSettings } from "@/config/site-settings";
import { siteSettings } from "@/db/schema";
import { getDb } from "@/server/db";
import { getLogger } from "@/server/logger";

export async function getSiteSettings(): Promise<SiteSettings> {
  const rows = await getDb()
    .select({
      group: siteSettings.group,
      key: siteSettings.key,
      // 不用列自带的转换：它会把已经解析好的文字再解析一次，纯数字的电话会变成数字而被忽略
      value: sql<unknown>`${siteSettings.value}`,
    })
    .from(siteSettings);
  const { settings, ignored } = resolveSiteSettings(rows);
  if (ignored.length > 0) {
    getLogger().warn({ keys: ignored }, "站点设置的内容不合格，已改用默认值");
  }
  return settings;
}

/**
 * 作品说明标准文本和它的版本（R6-13）。版本由保存日期和内容指纹组成，内容一样指纹就一样，
 * 日后可以核对客户收到的是哪一版。没有填写时返回 null。
 */
export async function getWorksStatement(): Promise<{ text: string; version: string } | null> {
  const { works } = await getSiteSettings();
  if (!works.statement) return null;
  const [row] = await getDb()
    .select({
      day: sql<string>`to_char(${siteSettings.updatedAt} at time zone ${site.timeZone}, 'YYYY-MM-DD')`,
    })
    .from(siteSettings)
    .where(and(eq(siteSettings.group, "works"), eq(siteSettings.key, "statement")));
  const fingerprint = createHash("sha256").update(works.statement).digest("hex").slice(0, 8);
  return { text: works.statement, version: `${row?.day ?? "默认"} ${fingerprint}` };
}
