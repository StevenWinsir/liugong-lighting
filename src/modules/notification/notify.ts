import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  notificationEvents,
  notificationPolicy,
  type DeliveryChannel,
  type NotificationEvent,
  type NotificationParams,
} from "@/config/notifications";
import { notificationDeliveries, notifications } from "@/db/schema";
import { listAdminIds, notificationEmailOf } from "@/modules/identity";
import type { Transaction } from "@/server/db";
import { enqueue } from "@/server/jobs";
import { copyFor } from "./templates";

export type NotifyInput = {
  event: NotificationEvent;
  /** 业务事件的唯一标识，例如 quote:编号:sent。同一事件重复调用不会重复通知 */
  eventKey: string;
  params: NotificationParams;
  /** 收通知的客户：有账号的传 userId，还没有账号的传 email */
  customer?: { userId: string } | { email: string };
  /** 收站内通知的工作室成员，不传时为全部管理员 */
  staffIds?: readonly string[];
  /** 点击站内通知后打开的页面 */
  href?: { customer?: string; staff?: string };
  /** 只通知其中一方，例如留言时不通知作者自己这一方 */
  only?: "customer" | "staff";
  /** 相同分组在一小时内合并成一封邮件，例如 project:项目编号 */
  mergeKey?: string;
};

/** 群机器人没有个人接收方，用固定名称。 */
const GROUP_RECIPIENT = "group";

/**
 * 发出一个业务事件的全部通知，必须和业务数据在同一事务：业务没有保存成功，就不会有通知。
 * 站内通知直接写入；站外的每个渠道各写一条投递记录、各排一个任务，互不影响（handoff 15）。
 */
export async function notify(tx: Transaction, input: NotifyInput): Promise<void> {
  const { inApp, external }: { inApp: readonly string[]; external: readonly DeliveryChannel[] } =
    notificationEvents[input.event];
  const { customer, only } = input;
  const toCustomer = only !== "staff";
  const toStaff = only !== "customer";

  if (toCustomer && inApp.includes("customer") && customer && "userId" in customer) {
    await writeInApp(tx, input, [customer.userId], input.href?.customer);
  }
  if (toStaff && inApp.includes("staff")) {
    await writeInApp(tx, input, input.staffIds ?? (await listAdminIds(tx)), input.href?.staff);
  }
  for (const channel of external) {
    if (channel === "email") {
      if (toCustomer && customer) await scheduleEmail(tx, input, customer);
    } else {
      await scheduleDelivery(tx, input, channel, { recipient: GROUP_RECIPIENT });
    }
  }
}

async function writeInApp(
  tx: Transaction,
  { event, eventKey, params }: NotifyInput,
  recipientIds: readonly string[],
  href: string | undefined,
): Promise<void> {
  if (recipientIds.length === 0) return;
  await tx
    .insert(notifications)
    .values(
      recipientIds.map((recipientId) => ({
        recipientId,
        type: event,
        ...copyFor(event, params),
        href,
        eventKey,
      })),
    )
    .onConflictDoNothing();
}

async function scheduleEmail(
  tx: Transaction,
  input: NotifyInput,
  customer: NonNullable<NotifyInput["customer"]>,
): Promise<void> {
  const target =
    "userId" in customer
      ? { recipientId: customer.userId, recipient: await notificationEmailOf(customer.userId, tx) }
      : { recipient: customer.email.trim().toLowerCase() };
  // 账号已停用，不再发送
  if (!target.recipient) return;
  await scheduleDelivery(tx, input, "email", { ...target, recipient: target.recipient });
}

async function scheduleDelivery(
  tx: Transaction,
  { event, eventKey, params, mergeKey }: NotifyInput,
  channel: DeliveryChannel,
  target: { recipient: string; recipientId?: string },
): Promise<void> {
  const idempotencyKey = `${eventKey}:${channel}:${target.recipientId ?? target.recipient}`;
  const merge = mergeKey
    ? await prepareMerge(tx, { mergeKey: `${event}:${mergeKey}`, idempotencyKey, channel, recipient: target.recipient })
    : undefined;
  if (merge?.duplicate) return;
  if (merge?.into) {
    await tx
      .update(notificationDeliveries)
      .set({
        params: { ...params, count: (merge.into.params.count ?? 1) + 1 },
        // 记下已合并的事件，同一条留言重复通知时不会多算
        mergedKeys: sql`array_append(${notificationDeliveries.mergedKeys}, ${idempotencyKey})`,
      })
      .where(eq(notificationDeliveries.id, merge.into.id));
    return;
  }
  const [delivery] = await tx
    .insert(notificationDeliveries)
    .values({
      channel,
      ...target,
      template: event,
      params,
      idempotencyKey,
      mergeKey: merge?.key,
      ...(merge?.sendAfter && { sendAfter: merge.sendAfter }),
    })
    .onConflictDoNothing({ target: notificationDeliveries.idempotencyKey })
    .returning({ id: notificationDeliveries.id });
  // 已经有同一条投递，说明这个事件通知过了
  if (!delivery) return;
  await enqueue(tx, "notificationDeliver", { deliveryId: delivery.id }, { startAfter: merge?.sendAfter });
}

/**
 * 一小时内最多一封：第一封立即发，之后的留言攒到满一小时再合成一封。
 * 已经有等着发的，就并进去；刚发过的，把下一封排到一小时之后。
 */
async function prepareMerge(
  tx: Transaction,
  target: { mergeKey: string; idempotencyKey: string; channel: DeliveryChannel; recipient: string },
) {
  const lock = `merge:${target.mergeKey}:${target.recipient}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);
  const [latest] = await tx
    .select({
      id: notificationDeliveries.id,
      status: notificationDeliveries.status,
      params: notificationDeliveries.params,
      nextAt: sql<string>`${notificationDeliveries.sendAfter} + make_interval(mins => ${notificationPolicy.mergeWindowMinutes})`,
      isRecent: sql<boolean>`${notificationDeliveries.sendAfter} > now() - make_interval(mins => ${notificationPolicy.mergeWindowMinutes})`,
      isDuplicate: sql<boolean>`${notificationDeliveries.idempotencyKey} = ${target.idempotencyKey} or ${target.idempotencyKey} = any(${notificationDeliveries.mergedKeys})`,
    })
    .from(notificationDeliveries)
    .where(
      and(
        eq(notificationDeliveries.mergeKey, target.mergeKey),
        eq(notificationDeliveries.recipient, target.recipient),
        eq(notificationDeliveries.channel, target.channel),
        inArray(notificationDeliveries.status, ["pending", "sending", "sent"]),
      ),
    )
    .orderBy(desc(notificationDeliveries.sendAfter))
    .limit(1)
    .for("update");
  if (!latest?.isRecent) return { key: target.mergeKey };
  if (latest.isDuplicate) return { key: target.mergeKey, duplicate: true };
  if (latest.status === "pending") return { key: target.mergeKey, into: latest };
  return { key: target.mergeKey, sendAfter: new Date(latest.nextAt) };
}
