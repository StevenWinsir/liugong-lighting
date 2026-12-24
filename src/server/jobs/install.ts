import type { QueueOptions } from "pg-boss";
import { jobPolicy, jobs, type JobName } from "@/config/jobs";
import { createBoss } from "./boss";

const DAY = 24 * 60 * 60;
const FAILURE_QUEUE = "jobFailure" satisfies JobName;

function queueOptions(name: JobName): QueueOptions & { deadLetter?: string } {
  const { retries, retryDelaySeconds, timeoutSeconds } = jobs[name];
  return {
    retryLimit: retries,
    retryDelay: retryDelaySeconds,
    retryBackoff: true,
    expireInSeconds: timeoutSeconds,
    heartbeatSeconds: jobPolicy.heartbeatSeconds,
    deleteAfterSeconds: jobPolicy.retentionDays * DAY,
    // 告警任务自己失败时只记日志，否则会无限循环
    ...(name !== FAILURE_QUEUE && { deadLetter: FAILURE_QUEUE }),
  };
}

/** 建立或更新任务表和队列参数，可重复执行。表结构的迁移由 pg-boss 自行管理（handoff 15.2）。 */
export async function installJobs(): Promise<void> {
  const boss = createBoss({ migrate: true });
  await boss.start();
  try {
    const names = Object.keys(jobs) as JobName[];
    // 其他队列都指向告警队列，它必须先存在
    names.sort((a, b) => Number(b === FAILURE_QUEUE) - Number(a === FAILURE_QUEUE));
    const existing = new Set((await boss.getQueues()).map((queue) => queue.name));
    for (const name of names) {
      if (existing.has(name)) await boss.updateQueue(name, queueOptions(name));
      else await boss.createQueue(name, queueOptions(name));
    }
  } finally {
    await boss.stop({ graceful: false });
  }
}
