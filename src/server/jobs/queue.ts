import type { JobName, jobs } from "@/config/jobs";
import type { Transaction } from "../db";
import { getBoss, inTransaction } from "./boss";

type ScheduleKey<N extends JobName> = (typeof jobs)[N] extends { schedules: infer S }
  ? keyof S
  : never;

/** 任务内容只放对象编号，执行时重新读取最新数据（handoff 15.2）。 */
export type JobPayloads = {
  fileProcess: { fileId: string };
  notificationDeliver: { deliveryId: string };
  cacheRefresh: { tags: string[] };
  fileCleanup: { plan: ScheduleKey<"fileCleanup"> };
  expiredDataCleanup: { plan: ScheduleKey<"expiredDataCleanup"> };
  worksRefresh: { plan: ScheduleKey<"worksRefresh"> };
  dueReminder: { plan: ScheduleKey<"dueReminder"> };
  reviewWatermark: { versionId: string };
  quotePdf: { quoteId: string };
  quoteExpire: { plan: ScheduleKey<"quoteExpire"> };
  /** 内容是失败任务原来的参数，不使用 */
  jobFailure: Record<string, unknown>;
};

/** 写入一个任务。必须传入事务，保证与业务数据一起成功或一起失败（handoff 4.4）。 */
export async function enqueue<N extends Exclude<JobName, "jobFailure">>(
  tx: Transaction,
  name: N,
  data: JobPayloads[N],
  { startAfter }: { startAfter?: Date } = {},
): Promise<string> {
  const boss = await getBoss();
  const id = await boss.send(name, data, { ...inTransaction(tx), startAfter });
  if (!id) throw new Error(`任务 ${name} 没有写入`);
  return id;
}
