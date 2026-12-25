import { uploadPolicy } from "./upload";

/** 后台任务参数，见 handoff 第 15 章。任务本身在 R4 起逐轮接入。 */

/** 任务表单独放在这个数据库模式里，结构由 pg-boss 自行管理。 */
export const jobSchema = "pgboss";

export const workerRuntime = {
  name: "worker",
  heartbeatIntervalMs: 15_000,
  /** 超过这个时长没有心跳，就绪检查判为失败 */
  heartbeatStaleMs: 60_000,
  /** 收到停止信号后等待当前任务结束的最长时间 */
  shutdownTimeoutMs: 60_000,
  /** 数据库没就绪时，隔多久再试 */
  startRetryMs: 5_000,
} as const;

export type JobDefinition = {
  label: string;
  /** 失败后的重试次数 */
  retries: number;
  /** 第一次重试前等待的秒数，之后每次加倍 */
  retryDelaySeconds: number;
  /** 单次执行的最长时间，超过按失败处理 */
  timeoutSeconds: number;
  /** 同时执行的个数，默认 1 */
  concurrency?: number;
  /** 定时计划，键作为参数传给任务。一律按 site.timeZone 解释 */
  schedules?: Readonly<Record<string, string>>;
};

const MINUTE = 60;

export const jobs = {
  fileProcess: {
    label: "文件校验与图片处理",
    retries: 3,
    retryDelaySeconds: 30,
    timeoutSeconds: 30 * MINUTE,
    concurrency: uploadPolicy.imageJobConcurrency,
  },
  notificationDeliver: {
    label: "通知投递",
    retries: 5,
    retryDelaySeconds: 30,
    timeoutSeconds: 2 * MINUTE,
    concurrency: 4,
  },
  cacheRefresh: {
    label: "刷新网站缓存",
    retries: 3,
    retryDelaySeconds: 10,
    timeoutSeconds: MINUTE,
  },
  fileCleanup: {
    label: "文件清理",
    retries: 1,
    retryDelaySeconds: 5 * MINUTE,
    timeoutSeconds: 30 * MINUTE,
    /** 未完成的上传每小时清理，无引用和已删除的文件每天清理（14.6） */
    schedules: { unfinished: "0 * * * *", expired: "0 3 * * *" },
  },
  expiredDataCleanup: {
    label: "过期数据清理",
    retries: 1,
    retryDelaySeconds: 5 * MINUTE,
    timeoutSeconds: 10 * MINUTE,
    schedules: { all: "0 4 * * *" },
  },
  worksRefresh: {
    label: "停止公开授权到期的作品",
    retries: 5,
    retryDelaySeconds: 30,
    timeoutSeconds: MINUTE,
    /** 授权以日期为准，过了零点就要生效（handoff R5-T4） */
    schedules: { daily: "1 0 * * *" },
  },
  dueReminder: {
    label: "到期与逾期提醒",
    retries: 1,
    retryDelaySeconds: 5 * MINUTE,
    timeoutSeconds: 5 * MINUTE,
    /** 早上九点提醒 */
    schedules: {
      inquiries: "0 9 * * *",
      quotes: "0 9 * * *",
      projects: "0 9 * * *",
      payments: "0 9 * * *",
    },
  },
  reviewWatermark: {
    label: "审核稿水印",
    retries: 3,
    retryDelaySeconds: 30,
    timeoutSeconds: 15 * MINUTE,
  },
  quotePdf: {
    label: "报价单 PDF",
    retries: 3,
    retryDelaySeconds: 30,
    timeoutSeconds: 2 * MINUTE,
  },
  quoteExpire: {
    label: "报价过期",
    retries: 1,
    retryDelaySeconds: 5 * MINUTE,
    timeoutSeconds: 5 * MINUTE,
    schedules: { hourly: "0 * * * *" },
  },
  /** 其他任务用完重试次数后进入这里，只负责告警 */
  jobFailure: {
    label: "任务失败告警",
    retries: 5,
    retryDelaySeconds: 30,
    timeoutSeconds: 2 * MINUTE,
  },
} as const satisfies Record<string, JobDefinition>;

export type JobName = keyof typeof jobs;

export const jobPolicy = {
  /** 执行中的任务超过这个时长没有心跳，判定 Worker 已中断，重新排队 */
  heartbeatSeconds: 30,
  /** 多久检查一次中断和超时的任务 */
  monitorIntervalSeconds: 15,
  /** 已结束的任务保留多久，供后台查看和手动重试 */
  retentionDays: 30,
} as const;
