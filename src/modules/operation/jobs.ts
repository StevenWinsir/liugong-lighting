import { z } from "zod";
import { listLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import { recordAudit } from "@/modules/audit";
import { authorize, type Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { countJobs, listJobs, requeueJob, type JobGroup, type JobSummary } from "@/server/jobs";

/** 列表页的网址参数，非法值回退到默认值（handoff 4.5）。 */
export const jobListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  group: z.enum(["failed", "waiting", "active", "completed"]).catch("failed"),
});

export type JobOverview = {
  counts: Record<JobGroup, number>;
  items: JobSummary[];
  pageCount: number;
};

/** 任务监控页：各状态的数量和当前分组的一页任务。只返回编号、次数和失败原因，不返回任务参数。 */
export async function getJobOverview(
  actor: Actor,
  { group, page }: z.output<typeof jobListSchema>,
): Promise<JobOverview> {
  authorize(actor, "content.manage");
  const [counts, items] = await Promise.all([countJobs(), listJobs(group, page)]);
  return { counts, items, pageCount: Math.ceil(counts[group] / listLimits.pageSize) };
}

export const jobIdSchema = z.object({ jobId: z.uuid() });

/** 把失败的任务重新排队，再给一次机会。 */
export async function retryJob(actor: Actor, jobId: string, ip: string): Promise<void> {
  authorize(actor, "content.manage");
  await getDb().transaction(async (tx) => {
    const name = await requeueJob(tx, jobId);
    if (!name) throw new AppError("not_found", messages.targetNotFound);
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "job.retried",
      objectType: "job",
      objectId: jobId,
      changes: { name },
      ip,
    });
  });
}
