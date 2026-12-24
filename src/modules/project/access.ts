import { and, eq, isNull, notInArray, sql, type SQL } from "drizzle-orm";
import { messages } from "@/config/messages";
import { deliverables, projects } from "@/db/schema";
import { can, deny, participates, scopeOf, type Actor } from "@/modules/identity";
import type { Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { isActive } from "./rules";

export const notFound = () => new AppError("not_found", messages.targetNotFound);

export const editedByOthers = () =>
  new AppError(
    "conflict",
    "这个项目刚被其他人改过，这次没有保存。您填写的内容还在，请先复制需要保留的部分，再刷新页面核对最新内容后重新操作。",
  );

/**
 * 当前用户能看到的项目，直接带进数据库查询（handoff 12.3）：客户看自己的，设计师看负责或参与的。
 * 查询必须已连接 projects。
 */
export function visibleProjects(actor: Actor): SQL {
  const scope = scopeOf(actor, "project.view");
  if (!scope) deny(actor, "project.view");
  return and(
    isNull(projects.deletedAt),
    scope === "own" ? eq(projects.customerId, actor.userId) : undefined,
    scope === "assigned" ? participates(actor) : undefined,
  )!;
}

/** 后台页面和员工操作的入口：客户即使能看自己的项目，也不能走这里。 */
export function assertStaff(actor: Actor): void {
  if (actor.role === "customer") deny(actor, "project.view");
}

/** 看得到项目的员工，就是负责人、成员或管理员，因此都能传成果。 */
export function assertMayUpload(actor: Actor): void {
  if (!can(actor, "deliverable.upload", { assigned: true })) deny(actor, "deliverable.upload");
}

export type LockedProject = typeof projects.$inferSelect;
export type LockedDeliverable = typeof deliverables.$inferSelect;

/** 锁定一个项目，供随后修改。看不到的按不存在处理。 */
export async function lockProject(
  tx: Transaction,
  actor: Actor,
  projectId: string,
  /** 只读取项目状态、不改项目时用共享锁，不同成果可以同时操作 */
  strength: "update" | "share" = "update",
): Promise<LockedProject> {
  const [project] = await tx
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), visibleProjects(actor)))
    .for(strength);
  if (!project) throw notFound();
  return project;
}

export function assertActive(project: LockedProject): void {
  if (!isActive(project.status)) throw new AppError("conflict", "项目已经结束，不能再修改。");
}

/**
 * 锁定一项成果和它的项目。一律先锁项目、再锁成果：项目转为已交付和重新打开成果
 * 同时发生时排队执行，不会互相等待。
 */
export async function lockDeliverable(
  tx: Transaction,
  actor: Actor,
  deliverableId: string,
): Promise<{ project: LockedProject; deliverable: LockedDeliverable }> {
  const [found] = await tx
    .select({ projectId: deliverables.projectId })
    .from(deliverables)
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .where(and(eq(deliverables.id, deliverableId), visibleProjects(actor)));
  if (!found) throw notFound();
  const project = await lockProject(tx, actor, found.projectId, "share");
  const [deliverable] = await tx
    .select()
    .from(deliverables)
    .where(eq(deliverables.id, deliverableId))
    .for("update");
  if (!deliverable) throw notFound();
  return { project, deliverable };
}

export const nextVersion = sql`${projects.version} + 1`;

/** 客户有没有还没结束的项目。有的话不能注销账号：还要确认成果、收付款和下载。 */
export async function hasActiveProject(tx: Transaction, customerId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.customerId, customerId),
        isNull(projects.deletedAt),
        notInArray(projects.status, ["completed", "terminated"]),
      ),
    )
    .limit(1);
  return Boolean(row);
}
