import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lt, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { listLimits, projectLimits } from "@/config/limits";
import { projectWorkflow, type FileStatus } from "@/config/workflow";
import {
  deliverableFiles,
  deliverableReviews,
  deliverables,
  deliverableVersions,
  files,
  inquiries,
  offlineVouchers,
  projectMembers,
  projectMessages,
  projectMilestones,
  projects,
  quotes,
  revisionComments,
  statusHistory,
  users,
} from "@/db/schema";
import { isProjectOpen, reviewCopyReady } from "@/modules/file";
import { deny, scopeOf, type Actor } from "@/modules/identity";
import { today } from "@/server/dates";
import { getDb } from "@/server/db";
import { assertStaff, notFound, visibleProjects } from "./access";
import { claimProjects } from "./claim";
import { remainingRevisions, type DeliverableStatus, type FileKind, type ProjectStatus } from "./rules";

const statusKeys = Object.keys(projectWorkflow) as [ProjectStatus, ...ProjectStatus[]];

/** 列表的网址参数，非法值回退到默认值（handoff 4.5）。 */
export const projectListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  status: z.enum(statusKeys).optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
});
export type ProjectListQuery = z.output<typeof projectListSchema>;

const nameOf = (person: Record<"name" | "email", AnyColumn>) =>
  sql<string | null>`coalesce(nullif(${person.name}, ''), ${person.email})`;
const manager = alias(users, "manager");

function assertCustomer(actor: Actor): void {
  if (scopeOf(actor, "project.view") !== "own") deny(actor, "project.view");
}

/** 项目里处于某种状态的成果数。单表查询时 Drizzle 会省去列的表名，子查询里必须写全。 */
const deliverableCount = (condition?: SQL) =>
  sql<number>`(select count(*)::int from deliverables d where d.project_id = projects.id${condition ? sql` and ${condition}` : sql``})`;

const rowColumns = {
  id: projects.id,
  number: projects.number,
  name: projects.name,
  status: projects.status,
  plannedStartOn: projects.plannedStartOn,
  plannedDeliveryOn: projects.plannedDeliveryOn,
  deliveredOn: projects.deliveredOn,
  createdAt: projects.createdAt,
};
const progressColumns = {
  deliverableTotal: deliverableCount(),
  approvedTotal: deliverableCount(sql`d.status = 'approved'`),
  inReviewTotal: deliverableCount(sql`d.status = 'in_review'`),
};
/** 过了计划交付日还没交付。 */
const isOverdue = sql<boolean>`coalesce(${projects.status} = 'in_progress' and ${projects.plannedDeliveryOn} < ${today}, false)`;

/** 后台项目列表，附每种状态的数量。设计师只看得到负责或参与的。 */
export async function listProjects(actor: Actor, { page, status, q }: ProjectListQuery) {
  assertStaff(actor);
  const db = getDb();
  const pattern = q && `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const filters = and(
    visibleProjects(actor),
    pattern ? or(sql`${projects.number} ilike ${pattern}`, sql`${projects.name} ilike ${pattern}`) : undefined,
  );
  const [groups, items] = await Promise.all([
    db.select({ status: projects.status, total: count() }).from(projects).where(filters).groupBy(projects.status),
    db
      .select({ ...rowColumns, ...progressColumns, isOverdue, manager: nameOf(manager) })
      .from(projects)
      .leftJoin(manager, eq(manager.id, projects.managerId))
      .where(and(filters, status && eq(projects.status, status)))
      .orderBy(desc(projects.createdAt), desc(projects.id))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  const counts = Object.fromEntries(statusKeys.map((key) => [key, 0])) as Record<ProjectStatus, number>;
  for (const group of groups) counts[group.status] = group.total;
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  return { items, counts, total, pageCount: Math.ceil((status ? counts[status] : total) / listLimits.pageSize) };
}
export type ProjectRow = Awaited<ReturnType<typeof listProjects>>["items"][number];

/** 工作台上的项目数字。 */
export async function getProjectBoard(actor: Actor) {
  assertStaff(actor);
  const [row] = await getDb()
    .select({
      pending: sql<number>`(count(*) filter (where ${projects.status} = 'pending'))::int`,
      inProgress: sql<number>`(count(*) filter (where ${projects.status} = 'in_progress'))::int`,
      overdue: sql<number>`(count(*) filter (where ${isOverdue}))::int`,
      changesRequested: sql<number>`coalesce(sum(${deliverableCount(sql`d.status = 'changes_requested'`)}) filter (where ${projects.status} = 'in_progress'), 0)::int`,
    })
    .from(projects)
    .where(visibleProjects(actor));
  return row!;
}

const milestonesOf = (projectId: string) =>
  getDb()
    .select({
      id: projectMilestones.id,
      name: projectMilestones.name,
      plannedOn: projectMilestones.plannedOn,
      completedOn: projectMilestones.completedOn,
      isOverdue: sql<boolean>`coalesce(${projectMilestones.completedOn} is null and ${projectMilestones.plannedOn} < ${today}, false)`,
    })
    .from(projectMilestones)
    .where(eq(projectMilestones.projectId, projectId))
    // 按计划日期排，没有日期的在最后
    .orderBy(sql`${projectMilestones.plannedOn} asc nulls last`, asc(projectMilestones.position));
export type MilestoneItem = Awaited<ReturnType<typeof milestonesOf>>[number];

/** 最近一次提交的版本号；还没提交过为 null。 */
const submittedVersion = sql<number | null>`(select max(v.version_number) from deliverable_versions v where v.deliverable_id = deliverables.id and v.submitted_at is not null)`;

const deliverableColumns = {
  id: deliverables.id,
  projectId: deliverables.projectId,
  milestoneId: deliverables.milestoneId,
  type: deliverables.type,
  name: deliverables.name,
  status: deliverables.status,
  statusChangedAt: deliverables.statusChangedAt,
  isRequired: deliverables.isRequired,
  includedRevisions: deliverables.includedRevisions,
  grantedRevisions: deliverables.grantedRevisions,
  usedRevisions: deliverables.usedRevisions,
  submittedVersion,
};

const deliverablesOf = async (projectId: string) =>
  (
    await getDb()
      .select(deliverableColumns)
      .from(deliverables)
      .where(eq(deliverables.projectId, projectId))
      .orderBy(asc(deliverables.createdAt), asc(deliverables.id))
      .limit(projectLimits.maxDeliverables)
  ).map((row) => ({ ...row, remaining: remainingRevisions(row) }));
export type DeliverableItem = Awaited<ReturnType<typeof deliverablesOf>>[number];

export type StatusEntry<S extends string> = {
  id: string;
  from: S | null;
  to: S;
  reason: string | null;
  actor: string | null;
  createdAt: Date;
};

const historyOf = <S extends string>(objectType: "project" | "deliverable", objectId: string): Promise<StatusEntry<S>[]> =>
  getDb()
    .select({
      id: statusHistory.id,
      from: sql<S | null>`${statusHistory.fromStatus}`,
      to: sql<S>`${statusHistory.toStatus}`,
      reason: statusHistory.reason,
      actor: nameOf(users),
      createdAt: statusHistory.createdAt,
    })
    .from(statusHistory)
    .leftJoin(users, eq(users.id, statusHistory.actorId))
    .where(and(eq(statusHistory.objectType, objectType), eq(statusHistory.objectId, objectId)))
    .orderBy(asc(statusHistory.createdAt))
    .limit(200);

/** 后台项目详情。 */
export async function getProject(actor: Actor, projectId: string) {
  assertStaff(actor);
  const db = getDb();
  const [row] = await db
    .select({
      ...rowColumns,
      ...progressColumns,
      isOverdue,
      managerId: projects.managerId,
      manager: nameOf(manager),
      pausedDays: projects.pausedDays,
      settlementNote: projects.settlementNote,
      statusChangedAt: projects.statusChangedAt,
      version: projects.version,
      inquiryId: projects.inquiryId,
      inquiryNumber: inquiries.number,
      quoteId: projects.quoteId,
      quoteNumber: quotes.number,
      quoteVersion: quotes.versionNumber,
      recipient: quotes.recipient,
      schedule: quotes.schedule,
      includedRevisions: quotes.includedRevisions,
      hasCustomer: sql<boolean>`${projects.customerId} is not null`,
    })
    .from(projects)
    .innerJoin(inquiries, eq(inquiries.id, projects.inquiryId))
    .innerJoin(quotes, eq(quotes.id, projects.quoteId))
    .leftJoin(manager, eq(manager.id, projects.managerId))
    .where(and(eq(projects.id, projectId), visibleProjects(actor)));
  if (!row) throw notFound();
  const [members, milestones, items, history] = await Promise.all([
    db
      .select({ userId: projectMembers.userId, role: projectMembers.role, name: nameOf(users) })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, projectId))
      .orderBy(asc(projectMembers.createdAt)),
    milestonesOf(projectId),
    deliverablesOf(projectId),
    historyOf<ProjectStatus>("project", projectId),
  ]);
  return { ...row, members, milestones, deliverables: items, history };
}
export type ProjectDetail = Awaited<ReturnType<typeof getProject>>;

/** 每页留言条数。 */
const MESSAGE_PAGE = 50;

/**
 * 项目留言，新的在后。客户只取得到给他看的：内部留言在查询条件里排除，不经过页面（R7-T11）。
 * before 为上一页最早一条的时间，用来往前翻。
 */
export async function listMessages(actor: Actor, projectId: string, before?: Date) {
  const isCustomer = actor.role === "customer";
  const rows = await getDb()
    .select({
      id: projectMessages.id,
      content: projectMessages.content,
      isInternal: projectMessages.isInternal,
      createdAt: projectMessages.createdAt,
      isMine: sql<boolean>`${projectMessages.authorId} = ${actor.userId}`,
      fromCustomer: sql<boolean>`${users.role} = 'customer'`,
      // 员工没填姓名时会退回到邮箱，不给客户看
      author: isCustomer ? sql<string | null>`nullif(${users.name}, '')` : nameOf(users),
    })
    .from(projectMessages)
    .innerJoin(projects, eq(projects.id, projectMessages.projectId))
    .innerJoin(users, eq(users.id, projectMessages.authorId))
    .where(
      and(
        eq(projectMessages.projectId, projectId),
        visibleProjects(actor),
        isCustomer ? eq(projectMessages.isInternal, false) : undefined,
        before && lt(projectMessages.createdAt, before),
      ),
    )
    .orderBy(desc(projectMessages.createdAt), desc(projectMessages.id))
    .limit(MESSAGE_PAGE + 1);
  const items = rows.slice(0, MESSAGE_PAGE).reverse();
  return { items, hasMore: rows.length > MESSAGE_PAGE };
}
export type MessageItem = Awaited<ReturnType<typeof listMessages>>["items"][number];

export type VersionFile = {
  versionId: string;
  fileId: string;
  kind: FileKind;
  name: string;
  extension: string;
  size: number;
  status: FileStatus;
  rejectReason: string | null;
  checksum: string | null;
  /** 带水印的审核稿已经生成；视频没有水印，始终为真 */
  reviewReady: boolean;
};

/** 一项成果的全部版本、文件、审核记录和意见，新的在前。 */
async function versionsOf(deliverableId: string, { submittedOnly }: { submittedOnly: boolean }) {
  const db = getDb();
  const submitter = alias(users, "submitter");
  const versions = await db
    .select({
      id: deliverableVersions.id,
      versionNumber: deliverableVersions.versionNumber,
      note: deliverableVersions.note,
      submittedAt: deliverableVersions.submittedAt,
      submittedBy: nameOf(submitter),
    })
    .from(deliverableVersions)
    .leftJoin(submitter, eq(submitter.id, deliverableVersions.submittedBy))
    .where(
      and(
        eq(deliverableVersions.deliverableId, deliverableId),
        submittedOnly ? isNotNull(deliverableVersions.submittedAt) : undefined,
      ),
    )
    .orderBy(desc(deliverableVersions.versionNumber));
  const versionIds = versions.map(({ id }) => id);
  if (versionIds.length === 0) return [];
  const reviewer = alias(users, "reviewer");
  const resolver = alias(users, "resolver");
  const [versionFiles, reviews, comments] = await Promise.all([
    db
      .select({
        versionId: deliverableFiles.versionId,
        fileId: files.id,
        kind: deliverableFiles.kind,
        name: files.originalName,
        extension: files.extension,
        size: files.size,
        status: files.status,
        rejectReason: files.rejectReason,
        checksum: files.checksum,
        reviewReady: reviewCopyReady(),
      })
      .from(deliverableFiles)
      .innerJoin(files, eq(files.id, deliverableFiles.fileId))
      .where(and(inArray(deliverableFiles.versionId, versionIds), isNull(files.deletedAt)))
      .orderBy(asc(deliverableFiles.createdAt), asc(files.id)),
    db
      .select({
        id: deliverableReviews.id,
        versionId: deliverableReviews.versionId,
        conclusion: deliverableReviews.conclusion,
        channel: deliverableReviews.channel,
        actorId: deliverableReviews.actorId,
        actor: nameOf(reviewer),
        ip: deliverableReviews.ip,
        note: deliverableReviews.note,
        files: deliverableReviews.files,
        createdAt: deliverableReviews.createdAt,
      })
      .from(deliverableReviews)
      .innerJoin(reviewer, eq(reviewer.id, deliverableReviews.actorId))
      .where(inArray(deliverableReviews.versionId, versionIds))
      .orderBy(asc(deliverableReviews.createdAt)),
    db
      .select({
        id: revisionComments.id,
        reviewId: revisionComments.reviewId,
        content: revisionComments.content,
        resolution: revisionComments.resolution,
        resolvedAt: revisionComments.resolvedAt,
        resolvedBy: nameOf(resolver),
      })
      .from(revisionComments)
      .innerJoin(deliverableReviews, eq(deliverableReviews.id, revisionComments.reviewId))
      .leftJoin(resolver, eq(resolver.id, revisionComments.resolvedBy))
      .where(inArray(deliverableReviews.versionId, versionIds))
      .orderBy(asc(revisionComments.position)),
  ]);
  return versions.map((version) => ({
    ...version,
    files: versionFiles.filter(({ versionId }) => versionId === version.id),
    reviews: reviews
      .filter(({ versionId }) => versionId === version.id)
      .map((review) => ({
        ...review,
        comments: comments.filter(({ reviewId }) => reviewId === review.id),
      })),
  }));
}
type VersionDetail = Awaited<ReturnType<typeof versionsOf>>[number];

const projectOfDeliverable = {
  projectNumber: projects.number,
  projectName: projects.name,
  projectStatus: projects.status,
};

/** 后台成果详情：版本、文件、审核记录、意见和凭证。 */
export async function getDeliverable(actor: Actor, deliverableId: string) {
  assertStaff(actor);
  const [row] = await getDb()
    .select({ ...deliverableColumns, ...projectOfDeliverable })
    .from(deliverables)
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .where(and(eq(deliverables.id, deliverableId), visibleProjects(actor)));
  if (!row) throw notFound();
  const [versions, history, vouchers, milestones] = await Promise.all([
    versionsOf(deliverableId, { submittedOnly: false }),
    historyOf<DeliverableStatus>("deliverable", deliverableId),
    // 凭证属于合同与收款资料，只有管理员能看（12.2）
    scopeOf(actor, "finance.view") === "all"
      ? getDb()
          .select({ reviewId: offlineVouchers.reviewId, fileId: files.id, name: files.originalName, size: files.size })
          .from(offlineVouchers)
          .innerJoin(files, eq(files.id, offlineVouchers.fileId))
          .innerJoin(deliverableReviews, eq(deliverableReviews.id, offlineVouchers.reviewId))
          .innerJoin(deliverableVersions, eq(deliverableVersions.id, deliverableReviews.versionId))
          .where(and(eq(deliverableVersions.deliverableId, deliverableId), isNull(files.deletedAt)))
          .orderBy(asc(offlineVouchers.createdAt))
      : [],
    milestonesOf(row.projectId),
  ]);
  return { ...row, remaining: remainingRevisions(row), versions, history, vouchers, milestones };
}
export type DeliverableDetail = Awaited<ReturnType<typeof getDeliverable>>;

const myColumns = { ...rowColumns, ...progressColumns };

/** 客户门户的项目列表。 */
export async function listMyProjects(actor: Actor, page: number) {
  assertCustomer(actor);
  await claimProjects(actor);
  const db = getDb();
  const mine = visibleProjects(actor);
  const [[total], items] = await Promise.all([
    db.select({ value: count() }).from(projects).where(mine),
    db
      .select(myColumns)
      .from(projects)
      .where(mine)
      .orderBy(desc(projects.createdAt), desc(projects.id))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return { items, pageCount: Math.ceil(total!.value / listLimits.pageSize) };
}
export type MyProjectRow = Awaited<ReturnType<typeof listMyProjects>>["items"][number];

/** 客户看自己的一个项目。员工名单、变更原因、款项说明都不返回（R7-T11）。 */
export async function getMyProject(actor: Actor, projectId: string) {
  assertCustomer(actor);
  await claimProjects(actor);
  const [row] = await getDb()
    .select({ ...myColumns, quoteId: projects.quoteId, quoteNumber: quotes.number, inquiryId: projects.inquiryId })
    .from(projects)
    .innerJoin(quotes, eq(quotes.id, projects.quoteId))
    .where(and(eq(projects.id, projectId), visibleProjects(actor)));
  if (!row) throw notFound();
  const [milestones, items] = await Promise.all([milestonesOf(projectId), deliverablesOf(projectId)]);
  return { ...row, milestones, deliverables: items };
}
export type MyProject = Awaited<ReturnType<typeof getMyProject>>;

/** 客户能看到的审核记录：自己的操作、意见和处理说明，不含 IP 和工作室登记的经过。 */
const forCustomer = (
  actor: Actor,
  { id, versionNumber, note, submittedAt, files: items, reviews }: VersionDetail,
) => ({
  id,
  versionNumber,
  note,
  submittedAt,
  files: items.map(({ fileId, kind, name, extension, size, reviewReady }) => ({
    fileId,
    kind,
    name,
    extension,
    size,
    reviewReady,
  })),
  reviews: reviews.map(({ id: reviewId, conclusion, channel, actorId, createdAt, comments }) => ({
    id: reviewId,
    conclusion,
    channel,
    isMine: actorId === actor.userId,
    createdAt,
    comments: comments.map(({ id: commentId, content, resolution }) => ({ id: commentId, content, resolution })),
  })),
});

/** 客户看一项成果。还没提交的版本不返回，也看不到正在准备。 */
export async function getMyDeliverable(actor: Actor, deliverableId: string) {
  assertCustomer(actor);
  await claimProjects(actor);
  const [row] = await getDb()
    .select({ ...deliverableColumns, ...projectOfDeliverable, isOpen: isProjectOpen() })
    .from(deliverables)
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .where(and(eq(deliverables.id, deliverableId), visibleProjects(actor)));
  if (!row) throw notFound();
  const versions = await versionsOf(deliverableId, { submittedOnly: true });
  const { isOpen, ...deliverable } = row;
  return {
    ...deliverable,
    remaining: remainingRevisions(row),
    versions: versions.map((version, index) => ({
      ...forCustomer(actor, version),
      /** 正式版现在能不能下载：只有最后确认的那一版，规则与下载接口一致（handoff 10.6） */
      finalsOpen: isOpen && row.status === "approved" && index === 0,
    })),
  };
}
export type MyDeliverable = Awaited<ReturnType<typeof getMyDeliverable>>;
export type MyVersion = MyDeliverable["versions"][number];

/** 等客户审核的成果，概览置顶（R7-11）。 */
export async function listAwaitingReviews(actor: Actor) {
  assertCustomer(actor);
  await claimProjects(actor);
  return getDb()
    .select({ ...deliverableColumns, ...projectOfDeliverable })
    .from(deliverables)
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .where(
      and(
        visibleProjects(actor),
        eq(deliverables.status, "in_review"),
        inArray(projects.status, ["in_progress", "paused", "delivered"]),
      ),
    )
    .orderBy(asc(deliverables.statusChangedAt))
    .limit(listLimits.pageSize);
}
export type AwaitingReview = Awaited<ReturnType<typeof listAwaitingReviews>>[number];
