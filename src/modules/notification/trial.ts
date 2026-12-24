import type { Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { notify } from "./notify";

const samples = {
  quoteReceived: { number: "BJ-TEST", summary: "这是一条测试通知，不是真实报价。" },
  systemFailure: { number: "测试告警", summary: "用来确认运维群能收到消息，不需要处理。" },
} as const;

/** 给调试页用：走完整的通知流程，收件人只能是自己或运维群。调用方负责限制环境。 */
export async function sendTestNotification(
  event: keyof typeof samples,
  { userId }: Actor,
  trialId: string,
): Promise<void> {
  await getDb().transaction((tx) =>
    notify(tx, {
      event,
      eventKey: `trial:${trialId}`,
      params: samples[event],
      customer: { userId },
    }),
  );
}
