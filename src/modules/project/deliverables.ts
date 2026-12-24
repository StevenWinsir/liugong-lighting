import { and, count, eq, isNotNull, isNull, max, sql } from "drizzle-orm";
import { projectLimits } from "@/config/limits";
import {
  deliverableFiles,
  deliverables,
  deliverableVersions,
  projectMilestones,
  quotes,
} from "@/db/schema";
import { recordAudit, recordStatusChange } from "@/modules/audit";
import { createOwnedUpload, discardFile, type UploadTicket } from "@/modules/file";
import { can, type Actor } from "@/modules/identity";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import {
  assertActive,
  assertMayUpload,
  lockDeliverable,
  lockProject,
  notFound,
  type LockedDeliverable,
  type LockedProject,
} from "./access";
import { sceneOf, type DeliverableCreation, type DeliverableUpdate, type DeliverableUpload } from "./rules";

async function assertMilestone(tx: Transaction, projectId: string, milestoneId: string | null): Promise<void> {
  if (!milestoneId) return;
  const rows = await tx
    .select({ id: projectMilestones.id })
    .from(projectMilestones)
    .where(and(eq(projectMilestones.id, milestoneId), eq(projectMilestones.projectId, projectId)));
  if (rows.length === 0) throw new AppError("invalid_input", "选择的里程碑已经不存在，请刷新页面。");
}

/** 新增一项成果。修改次数取报价约定的，只有管理员能另定。 */
export async function createDeliverable(
  actor: Actor,
  { projectId, includedRevisions, ...input }: DeliverableCreation,
  ip: string,
): Promise<{ deliverableId: string }> {
  assertMayUpload(actor);
  return getDb().transaction(async (tx) => {
    const project = await lockProject(tx, actor, projectId);
    assertActive(project);
    await assertMilestone(tx, projectId, input.milestoneId);
    const [existing] = await tx
      .select({ total: count() })
      .from(deliverables)
      .where(eq(deliverables.projectId, projectId));
    if (existing!.total >= projectLimits.maxDeliverables) {
      throw new AppError("conflict", `一个项目最多 ${projectLimits.maxDeliverables} 项成果。`);
    }
    const [quote] = await tx
      .select({ includedRevisions: quotes.includedRevisions })
      .from(quotes)
      .where(eq(quotes.id, project.quoteId));
    const custom = can(actor, "project.manage") ? includedRevisions : undefined;
    const [created] = await tx
      .insert(deliverables)
      .values({ ...input, projectId, includedRevisions: custom ?? quote!.includedRevisions })
      .returning({ id: deliverables.id, includedRevisions: deliverables.includedRevisions });
    const deliverableId = created!.id;
    await recordStatusChange(tx, {
      objectType: "deliverable",
      objectId: deliverableId,
      from: null,
      to: "drafting",
      actorId: actor.userId,
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "deliverable.created",
      objectType: "deliverable",
      objectId: deliverableId,
      changes: { projectId, ...input, includedRevisions: created!.includedRevisions },
      ip,
    });
    return { deliverableId };
  });
}

export async function updateDeliverable(
  actor: Actor,
  { deliverableId, includedRevisions, ...input }: DeliverableUpdate,
  ip: string,
): Promise<void> {
  assertMayUpload(actor);
  await getDb().transaction(async (tx) => {
    const { project, deliverable } = await lockDeliverable(tx, actor, deliverableId);
    assertActive(project);
    await assertMilestone(tx, project.id, input.milestoneId);
    const custom = can(actor, "project.manage") ? includedRevisions : undefined;
    const allowed = (custom ?? deliverable.includedRevisions) + deliverable.grantedRevisions;
    if (allowed < deliverable.usedRevisions) {
      throw new AppError("conflict", `客户已经用了 ${deliverable.usedRevisions} 次修改，不能改得比这更少。`);
    }
    await tx
      .update(deliverables)
      .set({ ...input, ...(custom !== undefined && { includedRevisions: custom }), version: sql`${deliverables.version} + 1` })
      .where(eq(deliverables.id, deliverableId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "deliverable.updated",
      objectType: "deliverable",
      objectId: deliverableId,
      changes: { ...input, includedRevisions: custom },
      ip,
    });
  });
}

/** 删除误建的成果项。提交过的不能删：客户看过，要留下记录。 */
export async function deleteDeliverable(
  actor: Actor,
  { deliverableId }: { deliverableId: string },
  ip: string,
): Promise<{ projectId: string }> {
  assertMayUpload(actor);
  return getDb().transaction(async (tx) => {
    const { project, deliverable } = await lockDeliverable(tx, actor, deliverableId);
    assertActive(project);
    const submitted = await tx
      .select({ id: deliverableVersions.id })
      .from(deliverableVersions)
      .where(
        and(eq(deliverableVersions.deliverableId, deliverableId), isNotNull(deliverableVersions.submittedAt)),
      )
      .limit(1);
    if (submitted.length > 0) {
      throw new AppError("conflict", "这项成果已经提交给客户，不能删除。不需要交付时，可以改为非必交。");
    }
    const draft = await draftOf(tx, deliverableId);
    if (draft) {
      const removed = await tx
        .delete(deliverableFiles)
        .where(eq(deliverableFiles.versionId, draft.id))
        .returning({ fileId: deliverableFiles.fileId });
      for (const { fileId } of removed) await discardFile(tx, fileId);
      await tx.delete(deliverableVersions).where(eq(deliverableVersions.id, draft.id));
    }
    await tx.delete(deliverables).where(eq(deliverables.id, deliverableId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "deliverable.deleted",
      objectType: "deliverable",
      objectId: deliverableId,
      changes: { projectId: project.id, name: deliverable.name },
      ip,
    });
    return { projectId: project.id };
  });
}

/** 还在准备、没有提交的版本。每项成果同时最多一个，由数据库唯一索引保证。 */
export async function draftOf(tx: Transaction, deliverableId: string) {
  const [draft] = await tx
    .select()
    .from(deliverableVersions)
    .where(and(eq(deliverableVersions.deliverableId, deliverableId), isNull(deliverableVersions.submittedAt)));
  return draft;
}

/** 此刻能不能放文件：只有制作中和需修改的成果可以准备新版本（handoff 10.5、R7-T9）。 */
export function assertPreparing(project: LockedProject, deliverable: LockedDeliverable): void {
  assertActive(project);
  if (project.status === "paused") {
    throw new AppError("conflict", "项目已暂停，恢复后再上传成果。");
  }
  if (deliverable.status === "in_review") {
    throw new AppError("conflict", "这项成果正在等客户审核，不能更换文件。客户提出修改后，再上传新版本。");
  }
  if (deliverable.status === "approved") {
    throw new AppError("conflict", "这项成果客户已经确认，不能更换文件。确需修改，请管理员先重新打开。");
  }
}

/** 取正在准备的版本，没有就新建。已提交的旧版本保留且只读。 */
async function prepareVersion(actor: Actor, deliverableId: string): Promise<string> {
  return getDb().transaction(async (tx) => {
    const { project, deliverable } = await lockDeliverable(tx, actor, deliverableId);
    assertPreparing(project, deliverable);
    const draft = await draftOf(tx, deliverableId);
    if (draft) return draft.id;
    const [last] = await tx
      .select({ number: max(deliverableVersions.versionNumber) })
      .from(deliverableVersions)
      .where(eq(deliverableVersions.deliverableId, deliverableId));
    const [created] = await tx
      .insert(deliverableVersions)
      .values({ deliverableId, versionNumber: (last?.number ?? 0) + 1 })
      .returning({ id: deliverableVersions.id });
    return created!.id;
  });
}

/** 申请上传成果文件。直接归到正在准备的版本，关闭页面后重新选同一文件可以接着传。 */
export async function createDeliverableUpload(
  actor: Actor,
  { deliverableId, kind, name, size, modifiedAt }: DeliverableUpload,
): Promise<UploadTicket> {
  assertMayUpload(actor);
  const versionId = await prepareVersion(actor, deliverableId);
  return createOwnedUpload(
    actor,
    {
      scene: sceneOf[kind],
      owner: { type: "deliverable_version", id: versionId },
      async onRegistered(tx, fileId) {
        // 从取得版本到登记文件之间，别人可能刚好提交了这一版
        const { project, deliverable } = await lockDeliverable(tx, actor, deliverableId);
        assertPreparing(project, deliverable);
        await tx.insert(deliverableFiles).values({ versionId, fileId, kind }).onConflictDoNothing();
      },
    },
    { name, size, modifiedAt },
  );
}

/** 删除还没提交的版本里的一个文件登记，返回有没有删到。先锁成果，不与提交同时进行。 */
async function detachFile(tx: Transaction, fileId: string, deliverableId?: string): Promise<boolean> {
  const [found] = await tx
    .select({ deliverableId: deliverables.id })
    .from(deliverableFiles)
    .innerJoin(deliverableVersions, eq(deliverableVersions.id, deliverableFiles.versionId))
    .innerJoin(deliverables, eq(deliverables.id, deliverableVersions.deliverableId))
    .where(
      and(eq(deliverableFiles.fileId, fileId), deliverableId ? eq(deliverables.id, deliverableId) : undefined),
    )
    .for("update", { of: deliverables });
  if (!found) return false;
  const draft = await draftOf(tx, found.deliverableId);
  if (!draft) return false;
  const removed = await tx
    .delete(deliverableFiles)
    .where(and(eq(deliverableFiles.fileId, fileId), eq(deliverableFiles.versionId, draft.id)))
    .returning({ id: deliverableFiles.id });
  return removed.length > 0;
}

/** 上传人撤回还没提交的成果文件，由 file 模块的 removeUpload 调用。 */
export const releaseDeliverableFile = (tx: Transaction, fileId: string): Promise<boolean> =>
  detachFile(tx, fileId);

/** 从正在准备的版本里移除文件，项目的任何成员都可以，不限上传人。 */
export async function removeDeliverableFile(
  actor: Actor,
  { deliverableId, fileId }: { deliverableId: string; fileId: string },
): Promise<void> {
  assertMayUpload(actor);
  await getDb().transaction(async (tx) => {
    const { project, deliverable } = await lockDeliverable(tx, actor, deliverableId);
    assertPreparing(project, deliverable);
    if (!(await detachFile(tx, fileId, deliverableId))) throw notFound();
    await discardFile(tx, fileId);
  });
}
