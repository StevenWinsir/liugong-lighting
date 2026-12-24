import { and, asc, eq, exists, inArray, isNotNull, isNull, ne, not, or, sql, type SQL } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { uploadPolicy } from "@/config/upload";
import * as schema from "@/db/schema";
import { fileDerivatives, files } from "@/db/schema";
import { getDb } from "@/server/db";
import { getLogger } from "@/server/logger";
import { abortUploads, deleteObject } from "@/server/storage";

export type CleanupPlan = "unfinished" | "expired";

/** 引用不算业务引用的表：随文件一起删除，或文件删除后自动置空。 */
const OWN_TABLES: readonly PgTable[] = [schema.fileDerivatives, schema.downloadLogs];

/**
 * 有没有被业务引用。直接从表结构里找出所有指向文件表的外键，
 * 以后新增询单附件、成果文件等表时自动计入，不会因为忘了改这里而误删。
 */
export function isReferenced(): SQL {
  const conditions = Object.values(schema)
    .filter((value) => value instanceof PgTable)
    .filter((table) => !OWN_TABLES.includes(table))
    .flatMap((table) =>
      getTableConfig(table).foreignKeys.flatMap((key) => {
        const { foreignTable, columns } = key.reference();
        if (foreignTable !== files) return [];
        return [exists(getDb().select({ one: sql`1` }).from(table).where(eq(columns[0]!, files.id)))];
      }),
    );
  return or(...conditions) ?? sql`false`;
}

const olderThan = (column: SQL | typeof files.createdAt | typeof files.deletedAt, unit: "hours" | "days", amount: number) =>
  sql`${column} < now() - make_interval(${sql.raw(unit)} => ${amount})`;

/** 每种情况的查询条件，见 handoff 14.6。 */
const reasons = {
  unfinished: {
    超时未完成: () =>
      and(
        eq(files.status, "pending"),
        isNull(files.deletedAt),
        olderThan(files.createdAt, "hours", uploadPolicy.unfinishedUploadTtlHours),
      ),
    已取消: () => eq(files.status, "discarded"),
  },
  expired: {
    无引用: () =>
      and(
        ne(files.status, "pending"),
        isNull(files.deletedAt),
        olderThan(files.createdAt, "days", uploadPolicy.orphanFileTtlDays),
        not(isReferenced()),
      ),
    已删除: () =>
      and(
        isNotNull(files.deletedAt),
        olderThan(files.deletedAt, "days", uploadPolicy.deletedFileRetentionDays),
        not(isReferenced()),
      ),
  },
} as const satisfies Record<CleanupPlan, Record<string, () => SQL | undefined>>;

export type CleanupItem = { fileId: string; objectKey: string; scene: string; reason: string };
export type CleanupReport = {
  plan: CleanupPlan;
  /** 符合条件的全部文件 */
  found: CleanupItem[];
  deleted: number;
  /** 数量超过上限，一个都没有删 */
  halted: boolean;
};

export class CleanupLimitError extends Error {
  constructor(readonly found: number, limit: number) {
    super(`文件清理已停止：符合条件的文件超过 ${limit} 个，一个都没有删除，需要人工核对`);
    this.name = "CleanupLimitError";
  }
}

async function findItems(plan: CleanupPlan, limit: number): Promise<CleanupItem[]> {
  const items: CleanupItem[] = [];
  for (const [reason, condition] of Object.entries(reasons[plan])) {
    const rows = await getDb()
      .select({ fileId: files.id, objectKey: files.objectKey, scene: files.scene })
      .from(files)
      .where(condition())
      .orderBy(asc(files.createdAt))
      .limit(limit + 1);
    items.push(...rows.map((row) => ({ ...row, reason })));
  }
  return items;
}

/** 删除一个文件的全部对象和记录。先改为待清理，再删对象，最后删记录，任何一步中断都能接着做。 */
async function purge(item: CleanupItem, plan: CleanupPlan): Promise<boolean> {
  const db = getDb();
  const condition = reasons[plan][item.reason as never] as () => SQL | undefined;
  // 从列出到删除之间可能刚好被引用或恢复上传，动手前按同样的条件再确认一次
  const [file] = await db
    .update(files)
    .set({ status: "discarded", deletedAt: sql`coalesce(${files.deletedAt}, now())` })
    .where(and(eq(files.id, item.fileId), condition()))
    .returning({ bucket: files.bucket, objectKey: files.objectKey });
  if (!file) return false;
  const derivatives = await db
    .select({ bucket: fileDerivatives.bucket, objectKey: fileDerivatives.objectKey })
    .from(fileDerivatives)
    .where(eq(fileDerivatives.fileId, item.fileId));
  if (plan === "unfinished") await abortUploads(file.bucket, file.objectKey);
  for (const object of [...derivatives, file]) await deleteObject(object.bucket, object.objectKey);
  await db.delete(files).where(inArray(files.id, [item.fileId]));
  return true;
}

/**
 * 清理文件。只处理数据库中有记录的文件，输出清单和数量。
 * 符合条件的超过上限时一个都不删并报错，防止程序或数据出错时大量误删。
 */
export async function cleanUpFiles(
  plan: CleanupPlan,
  {
    limit = uploadPolicy.cleanupMaxDeletesPerRun as number,
    dryRun = false,
  }: { limit?: number; dryRun?: boolean } = {},
): Promise<CleanupReport> {
  const found = await findItems(plan, limit);
  const logger = getLogger().child({ plan, found: found.length });
  if (found.length > limit) {
    logger.error({ alert: "file_cleanup_halted", limit }, "文件清理已停止：数量超过上限");
    return { plan, found, deleted: 0, halted: true };
  }
  let deleted = 0;
  if (!dryRun) {
    for (const item of found) if (await purge(item, plan)) deleted += 1;
  }
  logger.info({ items: found, deleted, dryRun }, "文件清理完成");
  return { plan, found, deleted, halted: false };
}

/** 定时任务的入口：超限时按失败处理，进入失败队列并发出告警。 */
export async function runScheduledCleanup(plan: CleanupPlan): Promise<void> {
  const { halted, found } = await cleanUpFiles(plan);
  if (halted) throw new CleanupLimitError(found.length, uploadPolicy.cleanupMaxDeletesPerRun);
}
