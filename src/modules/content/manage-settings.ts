import { eq, max, sql } from "drizzle-orm";
import { cacheTags } from "@/config/cache";
import { siteSettings } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { claimFiles, getPublicImages } from "@/modules/file";
import { authorize, listStaffIdsByEmail, type Actor } from "@/modules/identity";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { enqueue } from "@/server/jobs";
import { settingGroups, type SettingGroup } from "./settings-rules";
import { getSiteSettings } from "./site-settings";

/** 还没有人改过的分组 */
const UNTOUCHED = "default";
const revisionOf = sql<string>`coalesce(${max(siteSettings.updatedAt)}::text, ${UNTOUCHED})`;

/** 设置页需要的内容：当前值、各组的版本。 */
export async function getManagedSettings(actor: Actor) {
  authorize(actor, "content.manage");
  const [settings, rows] = await Promise.all([
    getSiteSettings(),
    getDb()
      .select({ group: siteSettings.group, revision: revisionOf })
      .from(siteSettings)
      .groupBy(siteSettings.group),
  ]);
  const saved = new Map(rows.map(({ group, revision }) => [group, revision]));
  const revisions = Object.fromEntries(
    settingGroups.map((group) => [group, saved.get(group) ?? UNTOUCHED]),
  ) as Record<SettingGroup, string>;
  return { settings, revisions };
}

type Row = { key: string; value: unknown; fileId?: string | null };

/** 保存一组设置，输入已按 settingSchemas 校验。 */
export async function saveSettings(
  actor: Actor,
  group: SettingGroup,
  { revision, ...values }: Record<string, unknown>,
  ip: string,
): Promise<void> {
  authorize(actor, "content.manage");
  await getDb().transaction(async (tx) => {
    // 同一组排队保存，第一次保存时还没有行可以锁
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`settings:${group}`}, 0))`);
    const [current] = await tx
      .select({ revision: revisionOf })
      .from(siteSettings)
      .where(eq(siteSettings.group, group));
    if (current!.revision !== revision) {
      throw new AppError(
        "conflict",
        "这组设置刚被其他人改过，这次没有保存。您填写的内容还在，请先复制需要保留的部分，再刷新页面核对。",
      );
    }
    const rows = await rowsOf(tx, actor, group, values);
    for (const { key, value, fileId = null } of rows) {
      const saved = { value, fileId, updatedBy: actor.userId, updatedAt: sql`clock_timestamp()` };
      await tx
        .insert(siteSettings)
        .values({ group, key, ...saved })
        .onConflictDoUpdate({ target: [siteSettings.group, siteSettings.key], set: saved });
    }
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "settings.updated",
      objectType: "site_settings",
      objectId: group,
      changes: Object.fromEntries(rows.map(({ key, value }) => [key, summarize(value)])),
      ip,
    });
    await enqueue(tx, "cacheRefresh", { tags: [cacheTags.siteSettings] });
  });
}

/** 长文本只记开头，审计不是备份 */
const summarize = (value: unknown) =>
  typeof value === "string" && value.length > 100 ? `${value.slice(0, 100)}…（${value.length} 字）` : value;

async function rowsOf(
  tx: Transaction,
  actor: Actor,
  group: SettingGroup,
  values: Record<string, unknown>,
): Promise<Row[]> {
  if (group === "notification") await assertStaffEmails(tx, values.recipientEmails as string[]);
  const { wechatImage, ...rest } = values;
  const rows: Row[] = Object.entries(rest).map(([key, value]) => ({ key, value }));
  if (group !== "contact" || wechatImage === "keep") return rows;
  if (wechatImage === "remove") return [...rows, { key: "wechatQrUrl", value: "" }];
  const fileId = String(wechatImage);
  await claimFiles(tx, actor, {
    fileIds: [fileId],
    scene: "workAsset",
    owner: { type: "site_settings", id: fileId },
  });
  const image = (await getPublicImages([fileId])).get(fileId);
  if (!image) throw new AppError("invalid_input", "二维码只能用 JPG、PNG、WebP 图片。");
  return [...rows, { key: "wechatQrUrl", value: image.webp.at(-1)!.src, fileId }];
}

async function assertStaffEmails(tx: Transaction, emails: readonly string[]): Promise<void> {
  const found = await listStaffIdsByEmail(tx, emails);
  if (found.length !== new Set(emails).size) {
    throw new AppError("conflict", "有成员已停用或换了邮箱，请刷新页面后重新选择。");
  }
}
