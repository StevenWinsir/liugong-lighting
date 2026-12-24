import type { JobWithMetadata } from "pg-boss";
import { jobPolicy, jobs, workerRuntime, type JobDefinition, type JobName } from "@/config/jobs";
import { site } from "@/config/site";
import { getLogger } from "../logger";
import { redactText } from "../redact";
import { createBoss } from "./boss";
import type { JobPayloads } from "./queue";

export type JobContext = {
  id: string;
  /** 第几次执行，从 1 开始 */
  attempt: number;
  /** 是否最后一次机会 */
  isLastAttempt: boolean;
  /** 仅告警任务：最终失败的是哪个任务 */
  source?: { name: string; id: string; retries: number; reason: string };
};

export type JobHandlers = {
  [N in JobName]: (data: JobPayloads[N], context: JobContext) => Promise<unknown>;
};

const errorText = (output: unknown): string => {
  const { message } = (output ?? {}) as { message?: unknown };
  return typeof message === "string" ? message : "没有错误说明";
};

function contextOf(job: JobWithMetadata<object>): JobContext {
  return {
    id: job.id,
    attempt: job.retryCount + 1,
    isLastAttempt: job.retryCount >= job.retryLimit,
    ...(job.sourceName &&
      job.sourceId && {
        source: {
          name: job.sourceName,
          id: job.sourceId,
          retries: job.sourceRetryCount ?? 0,
          reason: errorText(job.sourceOutput),
        },
      }),
  };
}

/** 执行一次任务。失败原因会存进任务表并显示在后台，因此先脱敏再交给队列。 */
async function execute(
  name: JobName,
  handler: (data: never, context: JobContext) => Promise<unknown>,
  job: JobWithMetadata<object>,
): Promise<void> {
  const context = contextOf(job);
  const logger = getLogger().child({ job: name, jobId: job.id, attempt: context.attempt });
  const startedAt = performance.now();
  try {
    await handler(job.data as never, context);
    logger.info({ ms: Math.round(performance.now() - startedAt) }, "任务完成");
  } catch (error) {
    logger.warn({ err: error, isLastAttempt: context.isLastAttempt }, "任务执行失败");
    throw new Error(redactText(error instanceof Error ? error.message : String(error)));
  }
}

/** 开始领取任务并登记定时计划。返回停止函数：不再领取新任务，等当前任务结束。 */
export async function startWorker(handlers: JobHandlers): Promise<() => Promise<void>> {
  const boss = createBoss({
    supervise: true,
    schedule: true,
    superviseIntervalSeconds: jobPolicy.monitorIntervalSeconds,
    monitorIntervalSeconds: jobPolicy.monitorIntervalSeconds,
  });
  // 比进程的总等待时间短一点：到时还没做完的任务先退回队列，再退出
  const timeout = workerRuntime.shutdownTimeoutMs - 5_000;
  const stop = () => boss.stop({ graceful: true, timeout });
  try {
    await boss.start();
    for (const name of Object.keys(jobs) as JobName[]) {
      const { schedules = {}, concurrency = 1 }: JobDefinition = jobs[name];
      for (const [key, cron] of Object.entries(schedules)) {
        await boss.schedule(name, cron, { plan: key }, { key, tz: site.timeZone });
      }
      // 改名或取消的计划要删掉，否则会一直按旧计划执行
      for (const { key } of await boss.getSchedules(name)) {
        if (!(key in schedules)) await boss.unschedule(name, key);
      }
      const options = { includeMetadata: true, localConcurrency: concurrency } as const;
      await boss.work(name, options, ([job]: JobWithMetadata<object>[]) =>
        execute(name, handlers[name], job!),
      );
    }
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
