import { and, count, eq, isNull, max, sql } from "drizzle-orm";
import { projectLimits } from "@/config/limits";
import { site } from "@/config/site";
import { canTransition, projectWorkflow } from "@/config/workflow";
import { deliverables, projectMembers, projectMilestones, projects } from "@/db/schema";
import { recordAudit, recordStatusChange } from "@/modules/audit";
import { settlementOf } from "@/modules/finance";
import { authorize, isActiveStaff, type Actor } from "@/modules/identity";
import { today } from "@/server/dates";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { assertActive, editedByOthers, lockProject, nextVersion, notFound, type LockedProject } from "./access";
import { notifyProject } from "./notices";
import type { MilestoneInput, ProjectPlan, ProjectRole, ProjectTransition } from "./rules";

/** 修改名称、负责人和计划日期。 */
export async function saveProjectPlan(
  actor: Actor,
  { projectId, version, ...plan }: ProjectPlan,
  ip: string,
): Promise<void> {
  authorize(actor, "project.manage");
  await getDb().transaction(async (tx) => {
    const project = await lockProject(tx, actor, projectId);
    if (project.version !== version) throw editedByOthers();
    assertActive(project);
    if (plan.managerId && plan.managerId !== project.managerId && !(await isActiveStaff(tx, plan.managerId))) {
      throw new AppError("invalid_input", "请选择在职的负责人。");
    }
    const { name, managerId, plannedStartOn, plannedDeliveryOn } = project;
    await tx.update(projects).set({ ...plan, version: nextVersion }).where(eq(projects.id, projectId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "project.updated",
      objectType: "project",
      objectId: projectId,
      changes: { from: { name, managerId, plannedStartOn, plannedDeliveryOn }, to: plan },
      ip,
    });
    if (plan.managerId && plan.managerId !== managerId && plan.managerId !== actor.userId) {
      await notifyProject(
        tx,
        { ...project, managerId: plan.managerId },
        {
          event: "projectReminder",
          key: `manager:${version + 1}`,
          summary: "项目负责人有变动，请查看计划和成果。",
          only: "staff",
          except: actor.userId,
        },
      );
    }
  });
}

/** 添加成员，或修改已有成员的分工。成员能看到项目并上传成果。 */
export async function setProjectMember(
  actor: Actor,
  { projectId, userId, role }: { projectId: string; userId: string; role: ProjectRole },
  ip: string,
): Promise<void> {
  authorize(actor, "project.manage");
  await getDb().transaction(async (tx) => {
    const project = await lockProject(tx, actor, projectId);
    assertActive(project);
    if (!(await isActiveStaff(tx, userId))) throw new AppError("invalid_input", "请选择在职的成员。");
    const [members] = await tx
      .select({ total: count() })
      .from(projectMembers)
      .where(eq(projectMembers.projectId, projectId));
    if (members!.total >= projectLimits.maxMembers) {
      throw new AppError("conflict", `一个项目最多 ${projectLimits.maxMembers} 名成员。`);
    }
    await tx
      .insert(projectMembers)
      .values({ projectId, userId, role })
      .onConflictDoUpdate({
        target: [projectMembers.projectId, projectMembers.userId],
        set: { role, updatedAt: sql`now()` },
      });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "project.member_set",
      objectType: "project",
      objectId: projectId,
      changes: { userId, role },
      ip,
    });
  });
}

/** 移除成员。移除后立即看不到这个项目；他上传过的成果和记录保留。 */
export async function removeProjectMember(
  actor: Actor,
  { projectId, userId }: { projectId: string; userId: string },
  ip: string,
): Promise<void> {
  authorize(actor, "project.manage");
  await getDb().transaction(async (tx) => {
    await lockProject(tx, actor, projectId);
    const removed = await tx
      .delete(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
      .returning({ userId: projectMembers.userId });
    if (removed.length === 0) throw notFound();
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "project.member_removed",
      objectType: "project",
      objectId: projectId,
      changes: { userId },
      ip,
    });
  });
}

/** 新增或修改里程碑。填了完成日期就算完成。 */
export async function saveMilestone(
  actor: Actor,
  { projectId, milestoneId, ...milestone }: MilestoneInput,
  ip: string,
): Promise<void> {
  authorize(actor, "project.manage");
  await getDb().transaction(async (tx) => {
    const project = await lockProject(tx, actor, projectId);
    assertActive(project);
    if (milestoneId) {
      const updated = await tx
        .update(projectMilestones)
        .set(milestone)
        .where(and(eq(projectMilestones.id, milestoneId), eq(projectMilestones.projectId, projectId)))
        .returning({ id: projectMilestones.id });
      if (updated.length === 0) throw notFound();
    } else {
      const [existing] = await tx
        .select({ total: count(), last: max(projectMilestones.position) })
        .from(projectMilestones)
        .where(eq(projectMilestones.projectId, projectId));
      if (existing!.total >= projectLimits.maxMilestones) {
        throw new AppError("conflict", `一个项目最多 ${projectLimits.maxMilestones} 个里程碑。`);
      }
      await tx
        .insert(projectMilestones)
        .values({ ...milestone, projectId, position: (existing!.last ?? 0) + 1 });
    }
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "project.milestone_saved",
      objectType: "project",
      objectId: projectId,
      changes: { milestoneId, ...milestone },
      ip,
    });
  });
}

/** 删除里程碑。归在它下面的成果保留，变为不属于任何里程碑。 */
export async function removeMilestone(
  actor: Actor,
  { projectId, milestoneId }: { projectId: string; milestoneId: string },
  ip: string,
): Promise<void> {
  authorize(actor, "project.manage");
  await getDb().transaction(async (tx) => {
    const project = await lockProject(tx, actor, projectId);
    assertActive(project);
    const [removed] = await tx
      .delete(projectMilestones)
      .where(and(eq(projectMilestones.id, milestoneId), eq(projectMilestones.projectId, projectId)))
      .returning({ name: projectMilestones.name });
    if (!removed) throw notFound();
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "project.milestone_removed",
      objectType: "project",
      objectId: projectId,
      changes: { name: removed.name },
      ip,
    });
  });
}

/** 必交成果没有全部确认时，不能转为已交付（handoff 10.4）。 */
async function assertDeliverable(tx: Transaction, projectId: string): Promise<void> {
  const [required] = await tx
    .select({
      total: count(),
      pending: sql<number>`(count(*) filter (where ${deliverables.status} <> 'approved'))::int`,
    })
    .from(deliverables)
    .where(and(eq(deliverables.projectId, projectId), eq(deliverables.isRequired, true)));
  if (required!.total === 0) {
    throw new AppError("conflict", "项目还没有必交成果，不能转为已交付。请先添加成果并由客户确认。");
  }
  if (required!.pending > 0) {
    throw new AppError("conflict", `还有 ${required!.pending} 项必交成果没有确认，不能转为已交付。`);
  }
}

/** 暂停的天数不计入工期：计划交付日和没完成的里程碑顺延同样的天数（handoff 10.4）。 */
async function resume(tx: Transaction, project: LockedProject): Promise<string> {
  const { rows } = await tx.execute<{ days: number }>(
    sql`select ${today} - (${project.statusChangedAt.toISOString()}::timestamptz at time zone ${site.timeZone})::date as days`,
  );
  const days = Math.max(0, rows[0]!.days);
  if (days > 0) {
    await tx
      .update(projects)
      .set({
        pausedDays: sql`${projects.pausedDays} + ${days}::int`,
        plannedDeliveryOn: sql`${projects.plannedDeliveryOn} + ${days}::int`,
      })
      .where(eq(projects.id, project.id));
    await tx
      .update(projectMilestones)
      .set({ plannedOn: sql`${projectMilestones.plannedOn} + ${days}::int` })
      .where(and(eq(projectMilestones.projectId, project.id), isNull(projectMilestones.completedOn)));
  }
  return `暂停了 ${days} 天，计划日期已顺延`;
}

/**
 * 款项条件（handoff 10.4）：首笔款已登记才能开工，结清才能完结；没有满足时，管理员写明情况可以放行。
 * 返回要存进项目的款项说明。
 */
async function checkPayments(
  tx: Transaction,
  { projectId, from, to, reason, settlementNote }: Omit<ProjectTransition, "isPaid">,
): Promise<{ note: string; paid: boolean | undefined }> {
  if (from === "pending" && to === "in_progress") {
    const { firstPaid } = await settlementOf(tx, projectId);
    if (!firstPaid && !reason) {
      throw new AppError("conflict", "首笔款还没有登记收齐，请先登记收款，或刷新页面后写明先开工的理由。");
    }
    return { note: "", paid: firstPaid };
  }
  if (to === "completed") {
    const { settled } = await settlementOf(tx, projectId);
    if (!settled && !settlementNote) {
      throw new AppError("conflict", "款项还没有结清，请先登记收款，或刷新页面后写明款项怎么处理。");
    }
    return { note: settlementNote || "款项已按收款登记结清", paid: settled };
  }
  return { note: to === "terminated" ? settlementNote : "", paid: undefined };
}

/** 修改项目状态的唯一入口（handoff 10.1）。流转和要写的内容见 rules 的 transitionNeeds。 */
export async function transitionProject(
  actor: Actor,
  // 页面传来的 isPaid 只影响表单要不要填说明，这里按收款登记重新核对
  input: Omit<ProjectTransition, "isPaid">,
  ip: string,
): Promise<void> {
  const { projectId, version, from, to, reason } = input;
  authorize(actor, "project.manage");
  await getDb().transaction(async (tx) => {
    const project = await lockProject(tx, actor, projectId);
    if (project.version !== version || project.status !== from) throw editedByOthers();
    if (!canTransition(projectWorkflow, project.status, to)) {
      throw new AppError("conflict", "当前状态不能这样变更，请刷新页面查看最新状态。");
    }
    if (to === "delivered") await assertDeliverable(tx, projectId);
    const { note: settlementNote, paid } = await checkPayments(tx, input);
    const resumed = from === "paused" && to === "in_progress" ? await resume(tx, project) : "";
    await tx
      .update(projects)
      .set({
        status: to,
        statusChangedAt: sql`now()`,
        version: nextVersion,
        deliveredOn: to === "delivered" ? today : to === "in_progress" ? null : undefined,
        ...(from === "pending" && to === "in_progress" && {
          plannedStartOn: sql`coalesce(${projects.plannedStartOn}, ${today})`,
        }),
        ...(settlementNote && { settlementNote }),
      })
      .where(eq(projects.id, projectId));
    await recordStatusChange(tx, {
      objectType: "project",
      objectId: projectId,
      from: project.status,
      to,
      reason:
        [from === "pending" && paid ? "首笔款已登记" : "", reason, resumed].filter(Boolean).join("；") || undefined,
      actorId: actor.userId,
    });
    // paid 为 false 表示款项条件没有满足、由管理员写明情况放行（handoff 10.4）
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "project.status_changed",
      objectType: "project",
      objectId: projectId,
      changes: { from: project.status, to, reason, settlementNote, ...(paid !== undefined && { paid }) },
      ip,
    });
  });
}
