import { eq } from "drizzle-orm";
import { jobs, type JobName } from "@/config/jobs";
import { notificationDeliveries } from "@/db/schema";
import { notify } from "@/modules/notification";
import { getDb } from "@/server/db";
import type { JobContext } from "@/server/jobs";
import { getLogger } from "@/server/logger";

/** 失败的正是运维群消息本身时不能再发群消息，否则会无限循环。 */
async function isOpsMessage(data: Record<string, unknown>): Promise<boolean> {
  if (typeof data["deliveryId"] !== "string") return false;
  const [delivery] = await getDb()
    .select({ channel: notificationDeliveries.channel })
    .from(notificationDeliveries)
    .where(eq(notificationDeliveries.id, data["deliveryId"]));
  return delivery?.channel === "wecomOps";
}

/** 任务用完重试次数后告警：写一条带 alert 标记的日志，并发到企业微信运维群（handoff 15.2）。 */
export async function reportJobFailure(
  data: Record<string, unknown>,
  { source }: Pick<JobContext, "source">,
): Promise<void> {
  if (!source) return;
  const label = jobs[source.name as JobName]?.label ?? source.name;
  getLogger().error(
    { alert: "job_failed", job: source.name, jobId: source.id, reason: source.reason },
    `任务失败，已进入失败队列：${label}`,
  );
  if (await isOpsMessage(data)) return;
  await getDb().transaction((tx) =>
    notify(tx, {
      event: "systemFailure",
      // 手动重试后再次失败要重新告警，因此带上重试次数
      eventKey: `job-failed:${source.id}:${source.retries}`,
      params: {
        number: `${label}失败`,
        summary: `已重试 ${source.retries} 次。原因：${source.reason.slice(0, 200)}\n请到后台“任务”页查看，处理后点“重试”。`,
      },
      mergeKey: `job:${source.name}`,
    }),
  );
}
