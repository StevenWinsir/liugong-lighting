import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { answerChannels } from "@/config/business";
import {
  deliverableFiles,
  deliverableReviews,
  deliverables,
  deliverableVersions,
  files,
  offlineVouchers,
  projects,
  revisionComments,
  type ReviewedFile,
} from "@/db/schema";
import { recordAudit, recordStatusChange, type AuditAction } from "@/modules/audit";
import { claimFiles } from "@/modules/file";
import { authorize, deny, type Actor } from "@/modules/identity";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { enqueue } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { headObject } from "@/server/storage";
import {
  assertActive,
  assertMayUpload,
  assertStaff,
  lockDeliverable,
  notFound,
  visibleProjects,
  type LockedDeliverable,
  type LockedProject,
} from "./access";
import { assertPreparing, draftOf } from "./deliverables";
import { notifyProject } from "./notices";
import { pendingPreviews } from "./review-copies";
import {
  mayChangeDeliverable,
  remainingRevisions,
  type DeliverableStatus,
  type OfflineReview,
  type Operator,
} from "./rules";

/** 修改成果状态的唯一入口（handoff 10.1）。调用前必须已锁定该行。 */
async function changeStatus(
  tx: Transaction,
  deliverable: LockedDeliverable,
  change: { to: DeliverableStatus; operator: Operator; actorId: string; reason?: string; usedRevisions?: number },
): Promise<void> {
  const { to, operator, actorId, reason, usedRevisions } = change;
  if (!mayChangeDeliverable(deliverable.status, to, operator)) {
    throw new AppError("conflict", "当前状态不能这样操作，请刷新页面查看最新状态。");
  }
  await tx
    .update(deliverables)
    .set({
      status: to,
      statusChangedAt: sql`now()`,
      version: sql`${deliverables.version} + 1`,
      ...(usedRevisions !== undefined && { usedRevisions }),
    })
    .where(eq(deliverables.id, deliverable.id));
  await recordStatusChange(tx, {
    objectType: "deliverable",
    objectId: deliverable.id,
    from: deliverable.status,
    to,
    reason,
    actorId,
  });
}

const filesOf = (tx: Transaction, versionId: string) =>
  tx
    .select({
      fileId: files.id,
      name: files.originalName,
      kind: deliverableFiles.kind,
      size: files.size,
      checksum: files.checksum,
      status: files.status,
      objectKey: files.objectKey,
    })
    .from(deliverableFiles)
    .innerJoin(files, eq(files.id, deliverableFiles.fileId))
    .where(and(eq(deliverableFiles.versionId, versionId), isNull(files.deletedAt)))
    .orderBy(asc(deliverableFiles.createdAt), asc(files.id));

/**
 * 提交审核（R7-07）：要有版本说明、至少一个预览版和一个正式版，而且全部通过校验。
 * 提交后这一版和它的文件由数据库锁定；客户确认的就是同一批文件，不会先看图、后换源文件。
 */
export async function submitDeliverable(
  actor: Actor,
  { deliverableId, note }: { deliverableId: string; note: string },
  ip: string,
): Promise<void> {
  assertMayUpload(actor);
  await getDb().transaction(async (tx) => {
    const { project, deliverable } = await lockDeliverable(tx, actor, deliverableId);
    assertPreparing(project, deliverable);
    if (project.status !== "in_progress") {
      throw new AppError("conflict", "项目还没有启动，不能提交审核。请管理员先把项目转为进行中。");
    }
    const version = await draftOf(tx, deliverableId);
    const items = version ? await filesOf(tx, version.id) : [];
    const has = (kind: ReviewedFile["kind"]) => items.some((item) => item.kind === kind);
    if (!version || !has("preview")) {
      throw new AppError("conflict", "请先上传至少一个预览版文件，客户审核时看的是预览版。");
    }
    if (!has("final")) {
      throw new AppError("conflict", "请先上传对应的正式版文件。客户确认后，正式版不能再更换。");
    }
    if (items.some(({ status }) => status !== "available")) {
      throw new AppError("conflict", "有文件还没有传完或没有通过校验，请等待完成，或移除后再提交。");
    }
    await tx
      .update(deliverableVersions)
      .set({ note, submittedBy: actor.userId, submittedAt: sql`now()` })
      .where(eq(deliverableVersions.id, version.id));
    await changeStatus(tx, deliverable, {
      to: "in_review",
      operator: "staff",
      actorId: actor.userId,
      reason: `提交第 ${version.versionNumber} 版`,
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "deliverable.submitted",
      objectType: "deliverable",
      objectId: deliverableId,
      changes: { versionNumber: version.versionNumber, files: items.length },
      ip,
    });
    await enqueue(tx, "reviewWatermark", { versionId: version.id });
    await notifyProject(tx, project, {
      event: "deliverableReview",
      key: `review:${version.id}`,
      summary: `“${deliverable.name}”第 ${version.versionNumber} 版已提交，请查看后确认或提出修改意见。`,
      only: "customer",
      deliverableId,
    });
  });
}

/**
 * 确认前核对存储里的内容和校验通过时一样。放在事务外：要逐个访问存储，不占着数据库的锁。
 * 已提交的版本不会再增减文件，因此事务里不用重查。
 */
async function assertFilesIntact(actor: Actor, versionId: string): Promise<void> {
  const rows = await getDb()
    .select({ id: files.id, objectKey: files.objectKey, checksum: files.checksum })
    .from(deliverableFiles)
    .innerJoin(files, eq(files.id, deliverableFiles.fileId))
    .innerJoin(deliverableVersions, eq(deliverableVersions.id, deliverableFiles.versionId))
    .innerJoin(deliverables, eq(deliverables.id, deliverableVersions.deliverableId))
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .where(
      and(eq(deliverableFiles.versionId, versionId), isNotNull(deliverableVersions.submittedAt), visibleProjects(actor)),
    );
  for (const { id, objectKey, checksum } of rows) {
    const current = await headObject("private", objectKey);
    if (current?.checksum === checksum) continue;
    getLogger().error({ fileId: id, alert: "file_tampered" }, "成果文件与提交时不一致，已停止审核");
    throw new AppError("conflict", "这一版的文件有异常，暂时不能确认。我们已收到提醒，请稍后再试或与我们联系。");
  }
}

type Review = {
  versionId: string;
  conclusion: "approved" | "changes_requested";
  comments: readonly string[];
  channel: keyof typeof answerChannels;
  note: string;
};

/**
 * 写入一次审核结论：核对版本、扣减修改次数、保存文件清单和校验值、保存意见。
 * 客户本人操作和线下确认走同一套规则，只有方式和操作人不同。
 */
async function applyReview(
  tx: Transaction,
  actor: Actor,
  { project, deliverable }: { project: LockedProject; deliverable: LockedDeliverable },
  { versionId, conclusion, comments, channel, note }: Review,
  ip: string,
): Promise<{ reviewId: string; versionNumber: number }> {
  assertActive(project);
  const [latest] = await tx
    .select()
    .from(deliverableVersions)
    .where(and(eq(deliverableVersions.deliverableId, deliverable.id), isNotNull(deliverableVersions.submittedAt)))
    .orderBy(desc(deliverableVersions.versionNumber))
    .limit(1);
  if (!latest) throw notFound();
  if (latest.id !== versionId) {
    throw new AppError("conflict", `已经有更新的第 ${latest.versionNumber} 版，请刷新页面，查看新版后再答复。`);
  }
  if (deliverable.status !== "in_review") {
    throw new AppError("conflict", "这一版已经答复过了，请刷新页面查看最新状态。");
  }
  const isChange = conclusion === "changes_requested";
  if (isChange && remainingRevisions(deliverable) === 0) {
    throw new AppError(
      "conflict",
      `约定的 ${deliverable.includedRevisions + deliverable.grantedRevisions} 次修改已经用完，继续修改需要另行报价。请在项目留言中告诉我们，或直接与我们联系。`,
    );
  }
  const items = await filesOf(tx, versionId);
  const [review] = await tx
    .insert(deliverableReviews)
    .values({
      versionId,
      conclusion,
      channel,
      actorId: actor.userId,
      ip,
      note,
      files: items.map(({ fileId, name, kind, size, checksum }) => ({ fileId, name, kind, size, checksum: checksum! })),
    })
    .returning({ id: deliverableReviews.id });
  if (isChange) {
    await tx
      .insert(revisionComments)
      .values(comments.map((content, index) => ({ reviewId: review!.id, position: index + 1, content })));
  }
  const by = channel === "customer" ? "客户" : "线下确认：客户";
  await changeStatus(tx, deliverable, {
    to: conclusion,
    operator: channel === "customer" ? "customer" : "admin",
    actorId: actor.userId,
    reason: isChange ? `${by}提出 ${comments.length} 条修改意见` : `${by}确认第 ${latest.versionNumber} 版`,
    ...(isChange && { usedRevisions: deliverable.usedRevisions + 1 }),
  });
  const action: AuditAction =
    channel === "offline"
      ? "deliverable.offline_reviewed"
      : isChange
        ? "deliverable.changes_requested"
        : "deliverable.approved";
  await recordAudit(tx, {
    actorId: actor.userId,
    action,
    objectType: "deliverable",
    objectId: deliverable.id,
    changes: { versionNumber: latest.versionNumber, conclusion, reviewId: review!.id },
    ip,
  });
  return { reviewId: review!.id, versionNumber: latest.versionNumber };
}

/** 客户本人确认，或提出一条以上修改意见（R7-08）。管理员不能代点（R7-T6）。 */
async function reviewAsCustomer(
  actor: Actor,
  { deliverableId, versionId, comments }: { deliverableId: string; versionId: string; comments?: readonly string[] },
  ip: string,
): Promise<void> {
  if (actor.role !== "customer") deny(actor, "deliverable.approve");
  // 还没看到就不能答复，否则确认记录说明不了客户看过什么。看不到的版本由后面的查询按不存在处理
  if ((await pendingPreviews(versionId, visibleProjects(actor))).length > 0) {
    throw new AppError("conflict", "审核稿还在生成，通常几分钟内完成。请查看后再答复。");
  }
  if (!comments) await assertFilesIntact(actor, versionId);
  await getDb().transaction(async (tx) => {
    const locked = await lockDeliverable(tx, actor, deliverableId);
    const { project, deliverable } = locked;
    authorize(actor, "deliverable.approve", { own: project.customerId === actor.userId });
    const { reviewId, versionNumber } = await applyReview(
      tx,
      actor,
      locked,
      {
        versionId,
        conclusion: comments ? "changes_requested" : "approved",
        comments: comments ?? [],
        channel: "customer",
        note: "",
      },
      ip,
    );
    await notifyProject(tx, project, {
      event: "deliverableAnswered",
      key: `answered:${reviewId}`,
      summary: comments
        ? `“${deliverable.name}”第 ${versionNumber} 版需要修改，共 ${comments.length} 条意见。`
        : `“${deliverable.name}”第 ${versionNumber} 版已确认。`,
      only: "staff",
      deliverableId,
    });
  });
}

export const approveDeliverable = (
  actor: Actor,
  input: { deliverableId: string; versionId: string },
  ip: string,
): Promise<void> => reviewAsCustomer(actor, { ...input, comments: undefined }, ip);

export const requestChanges = (
  actor: Actor,
  input: { deliverableId: string; versionId: string; comments: readonly string[] },
  ip: string,
): Promise<void> => reviewAsCustomer(actor, input, ip);

/** 登记线下确认：客户用微信、电话或书面答复时，由管理员上传凭证后登记（handoff 12.2、R7-T6）。 */
export async function recordOfflineReview(actor: Actor, input: OfflineReview, ip: string): Promise<void> {
  authorize(actor, "project.manage");
  const { deliverableId, versionId, conclusion, note, fileIds } = input;
  if (conclusion === "approved") await assertFilesIntact(actor, versionId);
  await getDb().transaction(async (tx) => {
    const locked = await lockDeliverable(tx, actor, deliverableId);
    const comments = input.conclusion === "changes_requested" ? input.comments : [];
    const { reviewId } = await applyReview(
      tx,
      actor,
      locked,
      { versionId, conclusion, comments, channel: "offline", note },
      ip,
    );
    await claimFiles(tx, actor, {
      fileIds,
      scene: "contractVoucher",
      owner: { type: "deliverable_review", id: reviewId },
    });
    await tx.insert(offlineVouchers).values(fileIds.map((fileId) => ({ reviewId, fileId })));
  });
}

/** 标记一条意见怎么处理的，客户能看到。提交新版本之前可以修改。 */
export async function resolveComment(
  actor: Actor,
  { commentId, resolution }: { commentId: string; resolution: string },
): Promise<void> {
  assertMayUpload(actor);
  await getDb().transaction(async (tx) => {
    const [found] = await tx
      .select({ deliverableId: deliverableVersions.deliverableId })
      .from(revisionComments)
      .innerJoin(deliverableReviews, eq(deliverableReviews.id, revisionComments.reviewId))
      .innerJoin(deliverableVersions, eq(deliverableVersions.id, deliverableReviews.versionId))
      .where(eq(revisionComments.id, commentId));
    if (!found) throw notFound();
    const { project, deliverable } = await lockDeliverable(tx, actor, found.deliverableId);
    assertActive(project);
    if (deliverable.status !== "changes_requested") {
      throw new AppError("conflict", "新版本已经提交，处理说明不能再改。");
    }
    await tx
      .update(revisionComments)
      .set({ resolution, resolvedAt: sql`now()`, resolvedBy: actor.userId })
      .where(eq(revisionComments.id, commentId));
  });
}

/** 修改次数用完后，管理员写明理由放行（handoff 10.5、R7-T8）。 */
export async function grantRevisions(
  actor: Actor,
  { deliverableId, count, reason }: { deliverableId: string; count: number; reason: string },
  ip: string,
): Promise<void> {
  authorize(actor, "project.manage");
  await getDb().transaction(async (tx) => {
    const { project, deliverable } = await lockDeliverable(tx, actor, deliverableId);
    assertActive(project);
    await tx
      .update(deliverables)
      .set({
        grantedRevisions: sql`${deliverables.grantedRevisions} + ${count}::int`,
        version: sql`${deliverables.version} + 1`,
      })
      .where(eq(deliverables.id, deliverableId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "deliverable.revisions_granted",
      objectType: "deliverable",
      objectId: deliverableId,
      changes: { count, reason, granted: deliverable.grantedRevisions + count },
      ip,
    });
  });
}

/** 重新打开已确认的成果（handoff 10.5）。原来的确认记录和文件不变，之后上传新版本再审核一次。 */
export async function reopenDeliverable(
  actor: Actor,
  { deliverableId, reason }: { deliverableId: string; reason: string },
  ip: string,
): Promise<void> {
  assertStaff(actor);
  authorize(actor, "project.manage");
  await getDb().transaction(async (tx) => {
    const { project, deliverable } = await lockDeliverable(tx, actor, deliverableId);
    assertActive(project);
    if (project.status === "delivered") {
      throw new AppError("conflict", "项目已经交付。请先把项目退回进行中，再重新打开成果。");
    }
    if (deliverable.status !== "approved") {
      throw new AppError("conflict", "只有已确认的成果需要重新打开。");
    }
    await changeStatus(tx, deliverable, {
      to: "changes_requested",
      operator: "admin",
      actorId: actor.userId,
      reason: `重新打开：${reason}`,
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "deliverable.reopened",
      objectType: "deliverable",
      objectId: deliverableId,
      changes: { reason },
      ip,
    });
  });
}
