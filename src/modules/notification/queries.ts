import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { listLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import {
  notificationPolicy,
  type DeliveryChannel,
  type DeliveryStatus,
} from "@/config/notifications";
import { notificationDeliveries, notifications } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { authorize, type Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { enqueue } from "@/server/jobs";
import { copyFor } from "./templates";

/** 列表页的网址参数，非法值回退到默认值（handoff 4.5）。 */
export const inboxQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export type InboxItem = {
  id: string;
  title: string;
  body: string;
  href: string | null;
  read: boolean;
  createdAt: Date;
};

export type Inbox = { items: InboxItem[]; unread: number; pageCount: number };

/** 自己的站内通知，未读在前。只按登录身份查询，看不到别人的。 */
export async function listInbox(actor: Actor, page: number): Promise<Inbox> {
  const db = getDb();
  const mine = eq(notifications.recipientId, actor.userId);
  const [[totals], items] = await Promise.all([
    db
      .select({
        total: count(),
        unread: sql<number>`(count(*) filter (where ${notifications.readAt} is null))::int`,
      })
      .from(notifications)
      .where(mine),
    db
      .select({
        id: notifications.id,
        title: notifications.title,
        body: notifications.body,
        href: notifications.href,
        read: sql<boolean>`${notifications.readAt} is not null`,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(mine)
      .orderBy(sql`${notifications.readAt} is not null`, desc(notifications.createdAt))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return {
    items,
    unread: totals!.unread,
    pageCount: Math.ceil(totals!.total / listLimits.pageSize),
  };
}

export const markReadSchema = z.object({
  /** 不传时全部标为已读 */
  notificationId: z.uuid().optional(),
});

export async function markRead(actor: Actor, notificationId?: string): Promise<void> {
  await getDb()
    .update(notifications)
    .set({ readAt: sql`now()` })
    .where(
      and(
        eq(notifications.recipientId, actor.userId),
        isNull(notifications.readAt),
        notificationId ? eq(notifications.id, notificationId) : undefined,
      ),
    );
}

export type DeliveryItem = {
  id: string;
  channel: DeliveryChannel;
  recipient: string;
  /** 通知的标题，含业务编号 */
  title: string;
  status: DeliveryStatus;
  attempts: number;
  errorReason: string | null;
  createdAt: Date;
};

/** 需要人工处理的投递：最终失败的和结果不明的。 */
const needsAttention = inArray(notificationDeliveries.status, ["failed", "uncertain"]);

export async function listTroubledDeliveries(
  actor: Actor,
  page: number,
): Promise<{ items: DeliveryItem[]; total: number; pageCount: number }> {
  authorize(actor, "content.manage");
  const db = getDb();
  const [[totals], items] = await Promise.all([
    db.select({ total: count() }).from(notificationDeliveries).where(needsAttention),
    db
      .select({
        id: notificationDeliveries.id,
        channel: notificationDeliveries.channel,
        recipient: notificationDeliveries.recipient,
        event: notificationDeliveries.template,
        params: notificationDeliveries.params,
        status: notificationDeliveries.status,
        attempts: notificationDeliveries.attempts,
        errorReason: notificationDeliveries.errorReason,
        createdAt: notificationDeliveries.createdAt,
      })
      .from(notificationDeliveries)
      .where(needsAttention)
      .orderBy(desc(notificationDeliveries.createdAt), desc(notificationDeliveries.id))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return {
    items: items.map(({ event, params, ...item }) => ({ ...item, title: copyFor(event, params).title })),
    total: totals!.total,
    pageCount: Math.ceil(totals!.total / listLimits.pageSize),
  };
}

export const deliveryIdSchema = z.object({ deliveryId: z.uuid() });

/** 管理员核对后重新发送。只对失败和结果不明的有效。 */
export async function resendDelivery(actor: Actor, deliveryId: string, ip: string): Promise<void> {
  authorize(actor, "content.manage");
  await getDb().transaction(async (tx) => {
    const [delivery] = await tx
      .update(notificationDeliveries)
      .set({ status: "pending", sendAfter: sql`now()` })
      .where(and(eq(notificationDeliveries.id, deliveryId), needsAttention))
      .returning({ channel: notificationDeliveries.channel });
    if (!delivery) throw new AppError("not_found", messages.targetNotFound);
    await enqueue(tx, "notificationDeliver", { deliveryId });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "delivery.resent",
      objectType: "notification_delivery",
      objectId: deliveryId,
      changes: { channel: delivery.channel },
      ip,
    });
  });
}

export type MailTrouble = { recipient: string; failures: number; lastFailedAt: Date };

/** 最近连续多次收不到邮件的地址，提示客服改用电话联系（handoff 15.3）。之后有一封成功就不再列出。 */
export async function listMailTroubles(actor: Actor): Promise<MailTrouble[]> {
  authorize(actor, "content.manage");
  const { rows } = await getDb().execute<{ recipient: string; failures: number; last_failed_at: string }>(sql`
    select recipient, count(*)::int as failures, max(updated_at) as last_failed_at
    from ${notificationDeliveries} as failed
    where channel = 'email' and status = 'failed' and not exists (
      select 1 from ${notificationDeliveries} as later
      where later.channel = 'email' and later.recipient = failed.recipient
        and later.status = 'sent' and later.sent_at > failed.created_at
    )
    group by recipient
    having count(*) >= ${notificationPolicy.mailTroubleThreshold}
    order by last_failed_at desc
    limit ${listLimits.pageSize}
  `);
  return rows.map((row) => ({
    recipient: row.recipient,
    failures: row.failures,
    lastFailedAt: new Date(row.last_failed_at),
  }));
}
