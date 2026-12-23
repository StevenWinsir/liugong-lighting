/** 后台任务参数，见 handoff 第 15 章。任务本身在 R4 起逐轮接入。 */
export const workerRuntime = {
  name: "worker",
  heartbeatIntervalMs: 15_000,
  /** 超过这个时长没有心跳，就绪检查判为失败 */
  heartbeatStaleMs: 60_000,
  /** 收到停止信号后等待当前任务结束的最长时间 */
  shutdownTimeoutMs: 60_000,
} as const;

type JobDefinition = { label: string; retries: number; cron?: string | readonly string[] };

/** cron 一律按 site.timeZone 解释；retries 为失败后的重试次数。 */
export const jobs = {
  fileProcess: { label: "文件校验与图片处理", retries: 3 },
  reviewWatermark: { label: "审核稿水印", retries: 3 },
  notificationDeliver: { label: "通知投递", retries: 5 },
  quotePdf: { label: "报价单 PDF", retries: 3 },
  quoteExpire: { label: "报价过期", retries: 1, cron: "0 * * * *" },
  dueReminder: { label: "到期与逾期提醒", retries: 1, cron: "0 9 * * *" },
  fileCleanup: { label: "文件清理", retries: 1, cron: ["0 * * * *", "0 3 * * *"] },
  expiredDataCleanup: { label: "过期数据清理", retries: 1, cron: "0 4 * * *" },
} as const satisfies Record<string, JobDefinition>;
