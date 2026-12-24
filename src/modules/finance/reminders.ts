import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { financeLimits } from "@/config/limits";
import { adminProjectFinanceHref } from "@/config/routes";
import { contracts, paymentPlans, projects } from "@/db/schema";
import { notify } from "@/modules/notification";
import { today } from "@/server/dates";
import { getDb } from "@/server/db";
import { getLogger } from "@/server/logger";
import { receivedOf } from "./access";

/** 一次最多提醒多少条，防止数据异常时刷屏。 */
const BATCH = 500;

/**
 * 应收日期临近或已过、还没收齐的节点，提醒管理员（R8-02）。临近和逾期各提醒一次，改期后重新计算。
 * 只提醒工作室，不自动催客户：什么时候催、怎么说由负责人决定。
 */
export async function remindPayments(): Promise<void> {
  const reminded = await getDb().transaction(async (tx) => {
    const rows = await tx
      .select({
        planId: paymentPlans.id,
        name: paymentPlans.name,
        dueOn: sql<string>`${paymentPlans.dueOn}`,
        isOverdue: sql<boolean>`${paymentPlans.dueOn} < ${today}`,
        projectId: projects.id,
        number: projects.number,
      })
      .from(paymentPlans)
      .innerJoin(contracts, eq(contracts.id, paymentPlans.contractId))
      .innerJoin(projects, eq(projects.id, contracts.projectId))
      .where(
        and(
          isNull(projects.deletedAt),
          sql`${projects.status} <> 'terminated'`,
          sql`${paymentPlans.dueOn} <= ${today} + ${financeLimits.dueReminderDays}::int`,
          sql`${paymentPlans.amount} > ${receivedOf(sql`${paymentPlans}.id`)}`,
        ),
      )
      .orderBy(asc(paymentPlans.dueOn))
      .limit(BATCH);
    for (const { planId, name, dueOn, isOverdue, projectId, number } of rows) {
      await notify(tx, {
        event: "paymentReminder",
        eventKey: `payment-plan:${planId}:${isOverdue ? "overdue" : "soon"}:${dueOn}`,
        params: {
          number,
          summary: isOverdue
            ? `“${name}”应在 ${dueOn} 收款，现在已经逾期，还没有收齐。`
            : `“${name}”应在 ${dueOn} 收款，请提前与客户确认。`,
        },
        href: { staff: adminProjectFinanceHref(projectId) },
      });
    }
    return rows.length;
  });
  getLogger().info({ payments: reminded }, "收款提醒完成");
}
