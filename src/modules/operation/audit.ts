import { and, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { listLimits } from "@/config/limits";
import { site } from "@/config/site";
import { auditLogs, users } from "@/db/schema";
import { auditActionLabels, auditObjectLabels, type AuditAction, type AuditEntry } from "@/modules/audit";
import { authorize, type Actor } from "@/modules/identity";
import { getDb } from "@/server/db";

type ObjectType = AuditEntry["objectType"];
const optionalDate = z.iso.date().optional().catch(undefined);

/** 列表页的网址参数，非法值当作没有填（handoff 4.5）。 */
export const auditListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  type: z.enum(Object.keys(auditObjectLabels) as [ObjectType, ...ObjectType[]]).optional().catch(undefined),
  /** 只看一个对象，或一个人的操作。从列表里点进来 */
  object: z.string().max(100).optional().catch(undefined),
  actor: z.uuid().optional().catch(undefined),
  from: optionalDate,
  to: optionalDate,
});
export type AuditListQuery = z.output<typeof auditListSchema>;

/** 审计日志，新的在前。只能查看，没有任何修改和删除的入口（handoff 12.2、16.1）。 */
export async function listAuditLogs(actor: Actor, { page, type, object, actor: by, from, to }: AuditListQuery) {
  authorize(actor, "audit.view");
  const matched = and(
    type ? eq(auditLogs.objectType, type) : undefined,
    object ? eq(auditLogs.objectId, object) : undefined,
    by ? eq(auditLogs.actorId, by) : undefined,
    from ? gte(auditLogs.createdAt, sql`(${from}::date::timestamp at time zone ${site.timeZone})`) : undefined,
    to ? lt(auditLogs.createdAt, sql`((${to}::date + 1)::timestamp at time zone ${site.timeZone})`) : undefined,
  );
  const [[total], items] = await Promise.all([
    getDb().select({ value: count() }).from(auditLogs).where(matched),
    getDb()
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        objectType: auditLogs.objectType,
        objectId: auditLogs.objectId,
        changes: auditLogs.changes,
        ip: auditLogs.ip,
        createdAt: auditLogs.createdAt,
        actorId: auditLogs.actorId,
        actorName: sql<string | null>`coalesce(nullif(${users.name}, ''), ${users.email})`,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(matched)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return {
    items: items.map((item) => ({
      ...item,
      // 以后改名或删掉的动作，仍显示原来的代号，不丢记录
      actionLabel: auditActionLabels[item.action as AuditAction] ?? item.action,
      objectLabel: auditObjectLabels[item.objectType as ObjectType] ?? item.objectType,
    })),
    total: total!.value,
    pageCount: Math.ceil(total!.value / listLimits.pageSize),
  };
}
export type AuditItem = Awaited<ReturnType<typeof listAuditLogs>>["items"][number];
