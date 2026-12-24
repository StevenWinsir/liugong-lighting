import { z } from "zod";
import { getEnv, LOG_WEBHOOK_URL } from "@/config/env";
import { notificationPolicy } from "@/config/notifications";
import { getLogger } from "./logger";

const replySchema = z.object({ errcode: z.number(), errmsg: z.string().optional() });

/** 发一条企业微信群消息，返回回执。ops 为运维群，没有单独配置时发到业务群。 */
export async function sendWecom(group: "business" | "ops", content: string): Promise<string> {
  const env = getEnv();
  const url =
    group === "ops" ? (env.WECOM_OPS_WEBHOOK_URL ?? env.WECOM_WEBHOOK_URL) : env.WECOM_WEBHOOK_URL;
  if (url === LOG_WEBHOOK_URL) {
    getLogger().info({ group }, `【日志通道，未真正发送】${content}`);
    return "日志通道，未真正发送";
  }
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgtype: "text", text: { content } }),
      signal: AbortSignal.timeout(notificationPolicy.webhookTimeoutMs),
    });
  } catch (error) {
    // 原始错误可能带着含密钥的地址，只保留错误类型
    throw new Error(`企业微信无法连接：${error instanceof Error ? error.name : "未知错误"}`);
  }
  // 企业微信出错时也返回 200，以 errcode 为准
  const reply = replySchema.safeParse(await response.json().catch(() => null));
  if (!response.ok || !reply.success || reply.data.errcode !== 0) {
    const reason = reply.success ? `${reply.data.errcode} ${reply.data.errmsg ?? ""}` : response.status;
    throw new Error(`企业微信拒绝了消息：${reason}`);
  }
  return "ok";
}
