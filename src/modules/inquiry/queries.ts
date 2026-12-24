import { and, asc, count, desc, eq, inArray, isNull, lte, ne, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import {
  buildingTypes,
  followUpMethods,
  inquiryAttachmentTypes,
  serviceTypes,
} from "@/config/business";
import { listLimits } from "@/config/limits";
import { inquiryWorkflow, type FileStatus } from "@/config/workflow";
import {
  files,
  inquiries,
  inquiryAttachments,
  inquiryFollowUps,
  inquiryServices,
  statusHistory,
  users,
} from "@/db/schema";
import { authorize, scopeOf, type Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { canHandle, contactVisible, notFound, operatorsOf, visibleInquiries } from "./access";
import { claimInquiries } from "./claim";
import { today } from "@/server/dates";
import { nextStatuses, openStatuses, type InquiryStatus, type ServiceType } from "./rules";

const statusKeys = Object.keys(inquiryWorkflow) as [InquiryStatus, ...InquiryStatus[]];
const pageNumber = z.coerce.number().int().min(1).max(10_000).catch(1);

/** 后台列表的网址参数，非法值回退到默认值（handoff 4.5）。 */
export const inquiryListSchema = z.object({
  page: pageNumber,
  status: z.enum(statusKeys).optional().catch(undefined),
  /** mine：我负责的；none：没有负责人的；或成员编号 */
  assignee: z.union([z.enum(["mine", "none"]), z.uuid()]).optional().catch(undefined),
  service: z.enum(Object.keys(serviceTypes) as [ServiceType]).optional().catch(undefined),
  building: z
    .enum(Object.keys(buildingTypes) as [keyof typeof buildingTypes])
    .optional()
    .catch(undefined),
  /** due：今天该跟进的，含逾期 */
  follow: z.literal("due").optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
});
export type InquiryListQuery = z.output<typeof inquiryListSchema>;

export type InquiryRow = {
  id: string;
  number: string;
  status: InquiryStatus;
  contactName: string;
  projectName: string | null;
  buildingType: keyof typeof buildingTypes;
  city: string;
  services: ServiceType[];
  assignee: string | null;
  nextFollowUpOn: string | null;
  isDue: boolean;
  createdAt: Date;
};

const servicesOf = sql<ServiceType[]>`(
  select coalesce(array_agg(${inquiryServices.serviceType} order by ${inquiryServices.serviceType}), '{}')
  from ${inquiryServices} where ${inquiryServices.inquiryId} = ${inquiries.id}
)`;
const nameOf = (person: Record<"name" | "email", AnyColumn>) =>
  sql<string | null>`coalesce(nullif(${person.name}, ''), ${person.email})`;
/** 约定的跟进日期已到，且还没有结束。 */
const isDue = and(lte(inquiries.nextFollowUpOn, today), inArray(inquiries.status, [...openStatuses]))!;

/** 按文字搜索。电话和邮箱只在有权查看联系方式的询单里匹配，否则能靠搜索试出客户的电话。 */
function matching(actor: Actor, q: string): SQL {
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const like = (column: SQL | typeof inquiries.number | typeof inquiries.city) => sql`${column} ilike ${pattern}`;
  return or(
    like(inquiries.number),
    sql`${inquiries.projectName} ilike ${pattern}`,
    sql`${inquiries.contactName} ilike ${pattern}`,
    like(inquiries.city),
    and(
      contactVisible(actor),
      or(sql`${inquiries.phone} ilike ${pattern}`, sql`${inquiries.email} ilike ${pattern}`),
    ),
  )!;
}

function filtersOf(actor: Actor, query: InquiryListQuery): SQL {
  const { assignee, service, building, follow, q } = query;
  return and(
    visibleInquiries(actor),
    assignee === "none" ? isNull(inquiries.assigneeId) : undefined,
    assignee && assignee !== "none"
      ? eq(inquiries.assigneeId, assignee === "mine" ? actor.userId : assignee)
      : undefined,
    service &&
      sql`exists (select 1 from ${inquiryServices} where ${inquiryServices.inquiryId} = ${inquiries.id} and ${inquiryServices.serviceType} = ${service})`,
    building && eq(inquiries.buildingType, building),
    follow && isDue,
    q ? matching(actor, q) : undefined,
  )!;
}

const rowColumns = {
  id: inquiries.id,
  number: inquiries.number,
  status: inquiries.status,
  contactName: inquiries.contactName,
  projectName: inquiries.projectName,
  buildingType: inquiries.buildingType,
  city: inquiries.city,
  services: servicesOf,
  assignee: nameOf(users),
  nextFollowUpOn: inquiries.nextFollowUpOn,
  isDue: sql<boolean>`coalesce(${isDue}, false)`,
  createdAt: inquiries.createdAt,
};

/** 后台询单列表，附每种状态的数量。 */
export async function listInquiries(
  actor: Actor,
  query: InquiryListQuery,
): Promise<{ items: InquiryRow[]; pageCount: number; counts: Record<InquiryStatus, number>; total: number }> {
  assertStaff(actor);
  const db = getDb();
  const filters = filtersOf(actor, query);
  const [groups, items] = await Promise.all([
    db
      .select({ status: inquiries.status, total: count() })
      .from(inquiries)
      .where(filters)
      .groupBy(inquiries.status),
    db
      .select(rowColumns)
      .from(inquiries)
      .leftJoin(users, eq(users.id, inquiries.assigneeId))
      .where(and(filters, query.status && eq(inquiries.status, query.status)))
      .orderBy(...(query.follow ? [asc(inquiries.nextFollowUpOn)] : []), desc(inquiries.createdAt), desc(inquiries.id))
      .limit(listLimits.pageSize)
      .offset((query.page - 1) * listLimits.pageSize),
  ]);
  const counts = Object.fromEntries(statusKeys.map((status) => [status, 0])) as Record<InquiryStatus, number>;
  for (const { status, total } of groups) counts[status] = total;
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const matched = query.status ? counts[query.status] : total;
  return { items, counts, total, pageCount: Math.ceil(matched / listLimits.pageSize) };
}

/** 后台页面的查询：客户即使能看自己的询单，也不能走这里。 */
function assertStaff(actor: Actor): void {
  authorize(actor, "inquiry.view", { own: false });
}

export type AttachmentItem = {
  fileId: string;
  name: string;
  size: number;
  category: keyof typeof inquiryAttachmentTypes;
  status: FileStatus;
  rejectReason: string | null;
  createdAt: Date;
};

async function listAttachments(inquiryId: string): Promise<AttachmentItem[]> {
  return getDb()
    .select({
      fileId: files.id,
      name: files.originalName,
      size: files.size,
      category: inquiryAttachments.category,
      status: files.status,
      rejectReason: files.rejectReason,
      createdAt: inquiryAttachments.createdAt,
    })
    .from(inquiryAttachments)
    .innerJoin(files, eq(files.id, inquiryAttachments.fileId))
    // 还没传完的不显示，24 小时后由清理任务删除
    .where(and(eq(inquiryAttachments.inquiryId, inquiryId), isNull(files.deletedAt), ne(files.status, "pending")))
    .orderBy(asc(inquiryAttachments.createdAt));
}

export type StatusEntry = {
  id: string;
  from: InquiryStatus | null;
  to: InquiryStatus;
  reason: string | null;
  actor: string | null;
  createdAt: Date;
};

const listHistory = (inquiryId: string) =>
  getDb()
    .select({
      id: statusHistory.id,
      from: sql<InquiryStatus | null>`${statusHistory.fromStatus}`,
      to: sql<InquiryStatus>`${statusHistory.toStatus}`,
      reason: statusHistory.reason,
      actor: nameOf(users),
      createdAt: statusHistory.createdAt,
    })
    .from(statusHistory)
    .leftJoin(users, eq(users.id, statusHistory.actorId))
    .where(and(eq(statusHistory.objectType, "inquiry"), eq(statusHistory.objectId, inquiryId)))
    .orderBy(asc(statusHistory.createdAt))
    .limit(200);

export type FollowUpItem = {
  id: string;
  method: keyof typeof followUpMethods;
  content: string;
  nextFollowUpOn: string | null;
  statementVersion: string | null;
  statementText: string | null;
  author: string | null;
  createdAt: Date;
};

const listFollowUps = (inquiryId: string): Promise<FollowUpItem[]> =>
  getDb()
    .select({
      id: inquiryFollowUps.id,
      method: inquiryFollowUps.method,
      content: inquiryFollowUps.content,
      nextFollowUpOn: inquiryFollowUps.nextFollowUpOn,
      statementVersion: inquiryFollowUps.statementVersion,
      statementText: inquiryFollowUps.statementText,
      author: nameOf(users),
      createdAt: inquiryFollowUps.createdAt,
    })
    .from(inquiryFollowUps)
    .innerJoin(users, eq(users.id, inquiryFollowUps.createdBy))
    .where(eq(inquiryFollowUps.inquiryId, inquiryId))
    .orderBy(desc(inquiryFollowUps.createdAt))
    .limit(200);

const projectColumns = {
  id: inquiries.id,
  number: inquiries.number,
  status: inquiries.status,
  projectName: inquiries.projectName,
  buildingType: inquiries.buildingType,
  city: inquiries.city,
  height: inquiries.height,
  area: inquiries.area,
  budgetRange: inquiries.budgetRange,
  expectedDate: inquiries.expectedDate,
  description: inquiries.description,
  missingInfo: inquiries.missingInfo,
  services: servicesOf,
  createdAt: inquiries.createdAt,
};

/** 后台询单详情。没有权限看联系方式时，电话和邮箱在查询时就是空的。 */
export async function getInquiry(actor: Actor, inquiryId: string) {
  assertStaff(actor);
  const enteredBy = alias(users, "entered_by_user");
  const visible = contactVisible(actor);
  const [row] = await getDb()
    .select({
      ...projectColumns,
      contactName: inquiries.contactName,
      phone: sql<string | null>`case when ${visible} then ${inquiries.phone} end`,
      email: sql<string | null>`case when ${visible} then ${inquiries.email} end`,
      contactVisible: visible,
      customerId: inquiries.customerId,
      closeReason: inquiries.closeReason,
      assigneeId: inquiries.assigneeId,
      assignee: nameOf(users),
      nextFollowUpOn: inquiries.nextFollowUpOn,
      sourcePage: inquiries.sourcePage,
      enteredBy: nameOf(enteredBy),
      version: inquiries.version,
    })
    .from(inquiries)
    .leftJoin(users, eq(users.id, inquiries.assigneeId))
    .leftJoin(enteredBy, eq(enteredBy.id, inquiries.enteredBy))
    .where(and(eq(inquiries.id, inquiryId), visibleInquiries(actor)));
  if (!row) throw notFound();
  const [attachments, history, followUps] = await Promise.all([
    listAttachments(inquiryId),
    listHistory(inquiryId),
    listFollowUps(inquiryId),
  ]);
  return {
    ...row,
    attachments,
    history,
    followUps,
    canHandle: canHandle(actor, row.assigneeId),
    nextStatuses: nextStatuses(row.status, operatorsOf(actor, row.assigneeId)),
  };
}
export type InquiryDetail = Awaited<ReturnType<typeof getInquiry>>;

/** 某位客户的历史询单，供客户档案页使用。登录前用同一邮箱提交、还没有归并的也列出来。 */
export async function listCustomerInquiries(
  actor: Actor,
  customer: { id: string; email: string },
): Promise<InquiryRow[]> {
  authorize(actor, "profile.manage");
  return getDb()
    .select(rowColumns)
    .from(inquiries)
    .leftJoin(users, eq(users.id, inquiries.assigneeId))
    .where(
      and(
        visibleInquiries(actor),
        or(
          eq(inquiries.customerId, customer.id),
          and(isNull(inquiries.customerId), eq(inquiries.email, customer.email)),
        ),
      ),
    )
    .orderBy(desc(inquiries.createdAt))
    .limit(100);
}

export type MyInquiryRow = Pick<
  InquiryRow,
  "id" | "number" | "status" | "projectName" | "buildingType" | "city" | "services" | "createdAt"
>;

export const myInquiryListSchema = inquiryListSchema.pick({ page: true });

/** 客户门户“我的需求”。先归并登录前提交的，再查询。 */
export async function listMyInquiries(
  actor: Actor,
  page: number,
): Promise<{ items: MyInquiryRow[]; pageCount: number; awaiting: MyInquiryRow[] }> {
  assertCustomer(actor);
  await claimInquiries(actor);
  const db = getDb();
  const mine = visibleInquiries(actor);
  const { id, number, status, projectName, buildingType, city, services, createdAt } = rowColumns;
  const columns = { id, number, status, projectName, buildingType, city, services, createdAt };
  const newestFirst = [desc(inquiries.createdAt), desc(inquiries.id)];
  const [[total], items, awaiting] = await Promise.all([
    db.select({ value: count() }).from(inquiries).where(mine),
    db
      .select(columns)
      .from(inquiries)
      .where(mine)
      .orderBy(...newestFirst)
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
    db
      .select(columns)
      .from(inquiries)
      .where(and(mine, eq(inquiries.status, "awaiting_info")))
      .orderBy(...newestFirst)
      .limit(listLimits.pageSize),
  ]);
  return { items, awaiting, pageCount: Math.ceil(total!.value / listLimits.pageSize) };
}

function assertCustomer(actor: Actor): void {
  if (scopeOf(actor, "inquiry.view") !== "own") throw notFound();
}

/** 客户看自己的一条需求。负责人、跟进记录、关闭原因都是内部信息，不返回。 */
export async function getMyInquiry(actor: Actor, inquiryId: string) {
  assertCustomer(actor);
  await claimInquiries(actor);
  const [row] = await getDb()
    .select({
      ...projectColumns,
      contactName: inquiries.contactName,
      phone: inquiries.phone,
      email: inquiries.email,
    })
    .from(inquiries)
    .where(and(eq(inquiries.id, inquiryId), visibleInquiries(actor)));
  if (!row) throw notFound();
  const [attachments, history] = await Promise.all([listAttachments(inquiryId), listHistory(inquiryId)]);
  return {
    ...row,
    attachments,
    history: history.map(({ id, to, createdAt }) => ({ id, to, createdAt })),
  };
}
export type MyInquiry = Awaited<ReturnType<typeof getMyInquiry>>;

/** 工作台首页的数字和待办（R6-11）。 */
export async function getInquiryBoard(actor: Actor) {
  assertStaff(actor);
  const db = getDb();
  const visible = visibleInquiries(actor);
  const mine = eq(inquiries.assigneeId, actor.userId);
  const amount = (condition: SQL) => sql<number>`(count(*) filter (where ${condition}))::int`;
  // 设计师只提醒自己负责的；管理员看全部，免得没有负责人的漏掉
  const dueScope = scopeOf(actor, "inquiry.handle") === "all" ? undefined : mine;
  const latest = (condition: SQL, order: SQL) =>
    db
      .select(rowColumns)
      .from(inquiries)
      .leftJoin(users, eq(users.id, inquiries.assigneeId))
      .where(and(visible, condition))
      .orderBy(order)
      .limit(10);
  const [[counts], fresh, due] = await Promise.all([
    db
      .select({
        fresh: amount(eq(inquiries.status, "new")),
        mine: amount(and(mine, inArray(inquiries.status, [...openStatuses]))!),
        due: amount(and(isDue, dueScope)!),
        awaiting: amount(and(eq(inquiries.status, "awaiting_info"), dueScope)!),
      })
      .from(inquiries)
      .where(visible),
    // 先来的先处理
    latest(eq(inquiries.status, "new"), asc(inquiries.createdAt)),
    latest(and(isDue, dueScope)!, asc(inquiries.nextFollowUpOn)),
  ]);
  return { counts: counts!, fresh, due };
}
export type InquiryBoard = Awaited<ReturnType<typeof getInquiryBoard>>;
