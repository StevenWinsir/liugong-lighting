import { and, eq, inArray, sql } from "drizzle-orm";
import { getEnv } from "@/config/env";
import type { DeliveryChannel } from "@/config/notifications";
import { routes } from "@/config/routes";
import { notificationDeliveries } from "@/db/schema";
import { notificationEmailOf } from "@/modules/identity";
import { getDb } from "@/server/db";
import type { JobContext } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { sendMail } from "@/server/mail";
import { redactText } from "@/server/redact";
import { sendWecom } from "@/server/wecom";
import { notify } from "./notify";
import { groupMessage, mailFor } from "./templates";

type Delivery = typeof notificationDeliveries.$inferSelect;

/** 每个渠道的发送方法，返回外部回执。新增渠道时在这里加一项。 */
const senders: Record<DeliveryChannel, (delivery: Delivery) => Promise<string>> = {
  async email({ id, recipient, recipientId, template, params }) {
    // 客户可能在排队期间换了邮箱，以发送时的为准
    const to = recipientId ? await notificationEmailOf(recipientId) : recipient;
    if (!to) throw new Error("接收人的账号已停用");
    const loginUrl = new URL(routes.login, getEnv().APP_BASE_URL).toString();
    return sendMail(to, mailFor(template, params, loginUrl), { reference: id });
  },
  wecom: ({ template, params }) => sendWecom("business", groupMessage(template, params)),
  wecomOps: ({ template, params }) => sendWecom("ops", groupMessage(template, params)),
  /** 预留给 U1，接入前没有事件使用这个渠道 */
  async sms() {
    throw new Error("短信渠道还没有启用");
  },
};

/** 失败原因给后台看：取最里层的技术原因，并遮盖邮箱和密钥。 */
function reasonOf(error: unknown): string {
  const inner = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  return redactText(inner instanceof Error ? inner.message : String(inner)).slice(0, 500);
}

/**
 * 执行一次投递。任务可能因为进程中断而重复执行，因此发送前后都改状态：
 * 已发送的直接跳过；停在“发送中”的说明上次发到一半，不知道对方收到没有，
 * 改为“结果不明”并告警，不自动重发，避免重复打扰（handoff 15.2）。
 */
export async function deliverNotification(
  deliveryId: string,
  { isLastAttempt }: Pick<JobContext, "isLastAttempt">,
): Promise<void> {
  const db = getDb();
  const at = eq(notificationDeliveries.id, deliveryId);
  const [delivery] = await db
    .update(notificationDeliveries)
    .set({ status: "sending", attempts: sql`${notificationDeliveries.attempts} + 1` })
    .where(and(at, inArray(notificationDeliveries.status, ["pending", "failed"])))
    .returning();
  if (!delivery) {
    return markUncertain(deliveryId);
  }

  let receipt: string;
  try {
    receipt = await senders[delivery.channel](delivery);
  } catch (error) {
    const errorReason = reasonOf(error);
    await db
      .update(notificationDeliveries)
      .set({ status: isLastAttempt ? "failed" : "pending", errorReason })
      .where(at);
    throw new Error(errorReason, { cause: error });
  }
  await db
    .update(notificationDeliveries)
    .set({ status: "sent", sentAt: sql`now()`, receipt: receipt.slice(0, 300), errorReason: null })
    .where(at);
}

async function markUncertain(deliveryId: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [interrupted] = await tx
      .update(notificationDeliveries)
      .set({ status: "uncertain", errorReason: "发送途中程序被中断，对方可能已经收到。" })
      .where(
        and(eq(notificationDeliveries.id, deliveryId), eq(notificationDeliveries.status, "sending")),
      )
      .returning({ channel: notificationDeliveries.channel });
    if (!interrupted) return;
    getLogger().error({ alert: "delivery_uncertain", deliveryId }, "通知可能已发出，需要人工核对");
    if (interrupted.channel === "wecomOps") return;
    await notify(tx, {
      event: "systemFailure",
      eventKey: `delivery-uncertain:${deliveryId}`,
      params: {
        number: "通知发送结果不明",
        summary: "程序在发送途中被中断，对方可能已经收到，因此没有自动重发。请到后台“任务”页核对。",
      },
      mergeKey: "delivery-uncertain",
    });
  });
}
