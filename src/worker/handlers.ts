import { refreshAuthorizedWorks } from "@/modules/content";
import { remindPayments } from "@/modules/finance";
import { processFile, runScheduledCleanup } from "@/modules/file";
import { purgeExpiredCredentials } from "@/modules/identity";
import { remindInquiries } from "@/modules/inquiry";
import { deliverNotification } from "@/modules/notification";
import { reportJobFailure } from "@/modules/operation";
import { prepareReviewCopies, remindProjects } from "@/modules/project";
import { anonymizeExpired } from "@/modules/privacy";
import { expireQuotes, generateQuotePdf, remindQuotes } from "@/modules/quote";
import { refreshWebCache } from "@/server/internal-api";
import type { JobHandlers } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { purgeExpiredRateLimits } from "@/server/rate-limit";

/** 早上的提醒，每类一个计划。 */
const reminders = {
  inquiries: remindInquiries,
  quotes: remindQuotes,
  projects: remindProjects,
  payments: remindPayments,
} as const;

/** 每种任务由哪个业务函数执行。漏写会在类型检查时报错。 */
export const handlers: JobHandlers = {
  fileProcess: ({ fileId }) => processFile(fileId),
  notificationDeliver: ({ deliveryId }, context) => deliverNotification(deliveryId, context),
  cacheRefresh: ({ tags }) => refreshWebCache(tags),
  fileCleanup: ({ plan }) => runScheduledCleanup(plan),
  async expiredDataCleanup() {
    const removed = { ...(await purgeExpiredCredentials()), rateLimits: await purgeExpiredRateLimits(), ...(await anonymizeExpired()) };
    getLogger().info(removed, "过期数据清理完成");
  },
  worksRefresh: refreshAuthorizedWorks,
  dueReminder: ({ plan }) => reminders[plan](),
  reviewWatermark: ({ versionId }) => prepareReviewCopies(versionId),
  quotePdf: ({ quoteId }) => generateQuotePdf(quoteId),
  quoteExpire: expireQuotes,
  jobFailure: reportJobFailure,
};
