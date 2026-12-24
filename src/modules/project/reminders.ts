import { and, asc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { projectLimits } from "@/config/limits";
import { deliverables, deliverableVersions, projectMilestones, projects } from "@/db/schema";
import { today } from "@/server/dates";
import { getDb, type Transaction } from "@/server/db";
import { getLogger } from "@/server/logger";
import { notifyProject } from "./notices";

/** 一次最多提醒多少条，防止数据异常时刷屏。 */
const BATCH = 500;

const project = {
  id: projects.id,
  number: projects.number,
  managerId: projects.managerId,
  customerId: projects.customerId,
  inquiryId: projects.inquiryId,
};
const inProgress = and(eq(projects.status, "in_progress"), isNull(projects.deletedAt));
const isSoon = (column: typeof projects.plannedDeliveryOn | typeof projectMilestones.plannedOn) =>
  sql`${column} <= ${today} + ${projectLimits.deliveryReminderDays}::int`;

/** 提交审核后多日没有答复的成果，每一版提醒一次客户和工作室。 */
async function remindReviews(tx: Transaction): Promise<number> {
  const rows = await tx
    .select({
      project,
      deliverableId: deliverables.id,
      name: deliverables.name,
      versionId: deliverableVersions.id,
      versionNumber: deliverableVersions.versionNumber,
    })
    .from(deliverables)
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .innerJoin(
      deliverableVersions,
      and(
        eq(deliverableVersions.deliverableId, deliverables.id),
        isNotNull(deliverableVersions.submittedAt),
        sql`${deliverableVersions.versionNumber} = (
          select max(v.version_number) from deliverable_versions v
          where v.deliverable_id = ${deliverables.id} and v.submitted_at is not null
        )`,
      ),
    )
    .where(
      and(
        inProgress,
        eq(deliverables.status, "in_review"),
        lt(
          deliverables.statusChangedAt,
          sql`now() - make_interval(days => ${projectLimits.reviewReminderDays})`,
        ),
      ),
    )
    .orderBy(asc(deliverables.statusChangedAt))
    .limit(BATCH);
  for (const row of rows) {
    await notifyProject(tx, row.project, {
      event: "deliverableReminder",
      key: `review-overdue:${row.versionId}`,
      summary: `“${row.name}”第 ${row.versionNumber} 版提交后已超过 ${projectLimits.reviewReminderDays} 天，还没有答复。`,
      deliverableId: row.deliverableId,
    });
  }
  return rows.length;
}

/** 计划交付日、里程碑日期临近或已过，提醒负责人。临近和逾期各提醒一次，改期后重新计算。 */
async function remindDates(tx: Transaction): Promise<number> {
  const deliveries = await tx
    .select({
      project,
      plannedOn: sql<string>`${projects.plannedDeliveryOn}`,
      isOverdue: sql<boolean>`${projects.plannedDeliveryOn} < ${today}`,
    })
    .from(projects)
    .where(and(inProgress, isSoon(projects.plannedDeliveryOn)))
    .orderBy(asc(projects.plannedDeliveryOn))
    .limit(BATCH);
  const milestones = await tx
    .select({
      project,
      milestoneId: projectMilestones.id,
      name: projectMilestones.name,
      plannedOn: sql<string>`${projectMilestones.plannedOn}`,
      isOverdue: sql<boolean>`${projectMilestones.plannedOn} < ${today}`,
    })
    .from(projectMilestones)
    .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
    .where(and(inProgress, isNull(projectMilestones.completedOn), isSoon(projectMilestones.plannedOn)))
    .orderBy(asc(projectMilestones.plannedOn))
    .limit(BATCH);
  const due = [
    ...deliveries.map((row) => ({ ...row, subject: "delivery", label: "项目" })),
    ...milestones.map((row) => ({ ...row, subject: `milestone:${row.milestoneId}`, label: `里程碑“${row.name}”` })),
  ];
  for (const { project: subject, plannedOn, isOverdue, ...row } of due) {
    await notifyProject(tx, subject, {
      event: "projectReminder",
      key: `${row.subject}:${isOverdue ? "overdue" : "soon"}:${plannedOn}`,
      summary: isOverdue
        ? `${row.label}计划 ${plannedOn} 完成，现在已经超期。请更新进度，或调整计划并告知客户。`
        : `${row.label}计划 ${plannedOn} 完成，请核对进度。`,
      only: "staff",
    });
  }
  return due.length;
}

/** 每天早上的项目提醒（R7-12）。同一件事只提醒一次，由事件标识去重。 */
export async function remindProjects(): Promise<void> {
  const reminded = await getDb().transaction(async (tx) => ({
    reviews: await remindReviews(tx),
    dates: await remindDates(tx),
  }));
  getLogger().info(reminded, "项目提醒完成");
}
