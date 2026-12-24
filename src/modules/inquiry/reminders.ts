import { and, asc, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { inquiryLimits } from "@/config/limits";
import { inquiries } from "@/db/schema";
import { getDb } from "@/server/db";
import { getLogger } from "@/server/logger";
import { today } from "@/server/dates";
import { notifyAssignee } from "./notices";
import { openStatuses } from "./rules";

/** 每天提醒一次的数量上限，防止数据异常时刷屏。 */
const BATCH = 500;

/**
 * 每天早上提醒：约定今天（或之前漏掉）跟进的，以及待补充资料超过 7 天的（handoff 10.2）。
 * 同一个约定日期、同一次待补充只提醒一次，逾期的在工作台一直显示。
 */
export async function remindInquiries(): Promise<void> {
  const overdue = sql<boolean>`${inquiries.status} = 'awaiting_info' and ${inquiries.statusChangedAt} < now() - make_interval(days => ${inquiryLimits.awaitingInfoReminderDays})`;
  const due = sql<boolean>`coalesce(${lte(inquiries.nextFollowUpOn, today)}, false)`;
  const sent = await getDb().transaction(async (tx) => {
    const rows = await tx
      .select({
        id: inquiries.id,
        number: inquiries.number,
        assigneeId: inquiries.assigneeId,
        nextFollowUpOn: inquiries.nextFollowUpOn,
        version: inquiries.version,
        statusChangedAt: inquiries.statusChangedAt,
        due,
        overdue,
      })
      .from(inquiries)
      .where(and(isNull(inquiries.deletedAt), inArray(inquiries.status, [...openStatuses]), or(due, overdue)))
      .orderBy(asc(inquiries.createdAt))
      .limit(BATCH);
    for (const row of rows) {
      if (row.due) {
        await notifyAssignee(tx, row, {
          event: "inquiryReminder",
          key: `follow-up:${row.nextFollowUpOn}`,
          summary: `约定在 ${row.nextFollowUpOn} 跟进，请联系客户并记录结果。`,
        });
      }
      if (row.overdue) {
        await notifyAssignee(tx, row, {
          event: "inquiryReminder",
          key: `awaiting:${row.statusChangedAt.toISOString()}`,
          summary: `客户超过 ${inquiryLimits.awaitingInfoReminderDays} 天没有补充资料，请电话联系，或视情况关闭。`,
        });
      }
    }
    return rows.length;
  });
  getLogger().info({ inquiries: sent }, "询单跟进提醒完成");
}
