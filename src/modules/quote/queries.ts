import { and, asc, count, desc, eq, inArray, isNull, notInArray, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { listLimits } from "@/config/limits";
import { quoteWorkflow, type FileStatus } from "@/config/workflow";
import {
  files,
  inquiries,
  offlineVouchers,
  projects,
  quoteItems,
  quotes,
  statusHistory,
  users,
} from "@/db/schema";
import { authorize, scopeOf, type Actor } from "@/modules/identity";
import { claimInquiries } from "@/modules/inquiry";
import { today } from "@/server/dates";
import { getDb } from "@/server/db";
import { notFound, visibleQuotes } from "./access";
import { parseDecimal } from "./calculate";
import { missingBeforeSend } from "./send";
import type { QuoteStatus } from "./rules";

const statusKeys = Object.keys(quoteWorkflow) as [QuoteStatus, ...QuoteStatus[]];

/** 列表的网址参数，非法值回退到默认值（handoff 4.5）。 */
export const quoteListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  status: z.enum(statusKeys).optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
});
export type QuoteListQuery = z.output<typeof quoteListSchema>;

export type QuoteRow = {
  id: string;
  number: string;
  versionNumber: number;
  status: QuoteStatus;
  title: string;
  recipient: string;
  total: number;
  validUntil: string | null;
  sentAt: Date | null;
  createdAt: Date;
};

const rowColumns = {
  id: quotes.id,
  number: quotes.number,
  versionNumber: quotes.versionNumber,
  status: quotes.status,
  title: quotes.title,
  recipient: quotes.recipient,
  total: quotes.total,
  validUntil: quotes.validUntil,
  sentAt: quotes.sentAt,
  createdAt: quotes.createdAt,
};

const nameOf = (person: Record<"name" | "email", AnyColumn>) =>
  sql<string | null>`coalesce(nullif(${person.name}, ''), ${person.email})`;

/** 后台页面的查询：客户即使能看自己的报价，也不能走这里。 */
const assertStaff = (actor: Actor): void => authorize(actor, "quote.draft");

function assertCustomer(actor: Actor): void {
  if (scopeOf(actor, "quote.view") !== "own") throw notFound();
}

/** 后台报价列表，附每种状态的数量。默认不显示已被替代和作废的，避免一份报价出现好几行。 */
export async function listQuotes(
  actor: Actor,
  { page, status, q }: QuoteListQuery,
): Promise<{ items: QuoteRow[]; pageCount: number; counts: Record<QuoteStatus, number>; total: number }> {
  assertStaff(actor);
  const db = getDb();
  const pattern = q && `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const filters = and(
    visibleQuotes(actor),
    pattern
      ? or(
          sql`${quotes.number} ilike ${pattern}`,
          sql`${quotes.title} ilike ${pattern}`,
          sql`${quotes.recipient} ilike ${pattern}`,
          sql`${inquiries.number} ilike ${pattern}`,
        )
      : undefined,
  );
  const [groups, items] = await Promise.all([
    db
      .select({ status: quotes.status, total: count() })
      .from(quotes)
      .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
      .where(filters)
      .groupBy(quotes.status),
    db
      .select(rowColumns)
      .from(quotes)
      .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
      .where(
        and(filters, status ? eq(quotes.status, status) : notInArray(quotes.status, ["superseded", "voided"])),
      )
      .orderBy(desc(quotes.createdAt), desc(quotes.id))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  const counts = Object.fromEntries(statusKeys.map((key) => [key, 0])) as Record<QuoteStatus, number>;
  for (const group of groups) counts[group.status] = group.total;
  const current = statusKeys.filter((key) => key !== "superseded" && key !== "voided");
  const total = current.reduce((sum, key) => sum + counts[key], 0);
  const matched = status ? counts[status] : total;
  return { items, counts, total, pageCount: Math.ceil(matched / listLimits.pageSize) };
}

const itemsOf = async (quoteIds: readonly string[]) => {
  const rows = await getDb()
    .select()
    .from(quoteItems)
    .where(inArray(quoteItems.quoteId, [...quoteIds]))
    .orderBy(asc(quoteItems.position));
  return (quoteId: string) =>
    rows
      .filter((row) => row.quoteId === quoteId)
      .map(({ name, description, quantity, unit, unitPrice, amount }) => ({
        name,
        description,
        quantity: parseDecimal(quantity, 2)!,
        unit,
        unitPrice,
        amount,
      }));
};

/** 客户和工作室都能看到的内容。 */
const contentColumns = {
  ...rowColumns,
  subtotal: quotes.subtotal,
  discount: quotes.discount,
  taxRate: quotes.taxRate,
  tax: quotes.tax,
  validDays: quotes.validDays,
  paymentMilestones: quotes.paymentMilestones,
  includedRevisions: quotes.includedRevisions,
  schedule: quotes.schedule,
  notes: quotes.notes,
  statementText: quotes.statementText,
  statementVersion: quotes.statementVersion,
  pdfFileId: quotes.pdfFileId,
  answerChannel: quotes.answerChannel,
  answeredAt: quotes.answeredAt,
  answerNote: quotes.answerNote,
  version: quotes.version,
};

/** 此刻能不能答复：已发送、没过期、询单还在等答复。 */
const isAnswerable = sql<boolean>`${quotes.status} = 'sent' and ${quotes.validUntil} >= ${today} and ${inquiries.status} = 'quoted'`;

/** 同一询单的其他版本，供切换和对比。客户只看得到发送过的。 */
async function versionsOf(actor: Actor, inquiryId: string) {
  return getDb()
    .select({
      id: quotes.id,
      versionNumber: quotes.versionNumber,
      status: quotes.status,
      total: quotes.total,
      sentAt: quotes.sentAt,
    })
    .from(quotes)
    .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
    .where(and(eq(quotes.inquiryId, inquiryId), visibleQuotes(actor)))
    .orderBy(desc(quotes.versionNumber));
}

/** 它前面最近一次发送过的版本，只取参与对比的内容。第一版没有可比的。 */
async function previousOf(actor: Actor, versions: Awaited<ReturnType<typeof versionsOf>>, versionNumber: number) {
  const previous = versions.find((item) => item.sentAt && item.versionNumber < versionNumber);
  if (!previous) return null;
  const {
    versionNumber: number,
    discount,
    taxRate,
    total,
    paymentMilestones,
    includedRevisions,
    validDays,
    schedule,
    notes,
  } = quotes;
  const [row] = await getDb()
    .select({
      id: quotes.id,
      ...{ versionNumber: number, discount, taxRate, total, paymentMilestones },
      ...{ includedRevisions, validDays, schedule, notes },
    })
    .from(quotes)
    .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
    .where(and(eq(quotes.id, previous.id), visibleQuotes(actor)));
  return row ? { ...row, items: (await itemsOf([row.id]))(row.id) } : null;
}

export type StatusEntry = {
  id: string;
  from: QuoteStatus | null;
  to: QuoteStatus;
  reason: string | null;
  actor: string | null;
  createdAt: Date;
};

const historyOf = (quoteId: string): Promise<StatusEntry[]> =>
  getDb()
    .select({
      id: statusHistory.id,
      from: sql<QuoteStatus | null>`${statusHistory.fromStatus}`,
      to: sql<QuoteStatus>`${statusHistory.toStatus}`,
      reason: statusHistory.reason,
      actor: nameOf(users),
      createdAt: statusHistory.createdAt,
    })
    .from(statusHistory)
    .leftJoin(users, eq(users.id, statusHistory.actorId))
    .where(and(eq(statusHistory.objectType, "quote"), eq(statusHistory.objectId, quoteId)))
    .orderBy(asc(statusHistory.createdAt))
    .limit(100);

export type VoucherItem = { fileId: string; name: string; size: number; status: FileStatus };

/** 后台报价详情。 */
export async function getQuote(actor: Actor, quoteId: string) {
  assertStaff(actor);
  const answeredBy = alias(users, "answered_by_user");
  const createdBy = alias(users, "created_by_user");
  const [row] = await getDb()
    .select({
      ...contentColumns,
      internalNote: quotes.internalNote,
      inquiryId: quotes.inquiryId,
      inquiryNumber: inquiries.number,
      inquiryStatus: inquiries.status,
      /** 能不能通知到客户 */
      reachable: sql<boolean>`${inquiries.customerId} is not null or ${inquiries.email} is not null`,
      createdBy: nameOf(createdBy),
      answeredBy: nameOf(answeredBy),
      answerIp: quotes.answerIp,
      projectId: projects.id,
      projectNumber: projects.number,
      isAnswerable,
    })
    .from(quotes)
    .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
    .leftJoin(createdBy, eq(createdBy.id, quotes.createdBy))
    .leftJoin(answeredBy, eq(answeredBy.id, quotes.answeredBy))
    .leftJoin(projects, eq(projects.quoteId, quotes.id))
    .where(and(eq(quotes.id, quoteId), visibleQuotes(actor)));
  if (!row) throw notFound();
  const [items, versions, history, vouchers] = await Promise.all([
    itemsOf([quoteId]).then((find) => find(quoteId)),
    versionsOf(actor, row.inquiryId),
    historyOf(quoteId),
    // 凭证属于合同与收款资料，只有管理员能看（12.2）
    scopeOf(actor, "finance.view") === "all" ? listVouchers(quoteId) : [],
  ]);
  return {
    ...row,
    items,
    versions,
    history,
    vouchers,
    previous: await previousOf(actor, versions, row.versionNumber),
    missing: row.status === "draft" ? missingBeforeSend({ ...row, items }) : [],
  };
}
export type QuoteDetail = Awaited<ReturnType<typeof getQuote>>;

const listVouchers = (quoteId: string): Promise<VoucherItem[]> =>
  getDb()
    .select({ fileId: files.id, name: files.originalName, size: files.size, status: files.status })
    .from(offlineVouchers)
    .innerJoin(files, eq(files.id, offlineVouchers.fileId))
    .where(and(eq(offlineVouchers.quoteId, quoteId), isNull(files.deletedAt)))
    .orderBy(asc(offlineVouchers.createdAt));

/** 一条询单的全部报价版本，供询单页显示。 */
export async function listInquiryQuotes(actor: Actor, inquiryId: string) {
  assertStaff(actor);
  return versionsOf(actor, inquiryId);
}

/** 工作台：等客户答复的，以及拒绝、过期后还没有处理的。 */
export async function getQuoteBoard(actor: Actor) {
  assertStaff(actor);
  const [row] = await getDb()
    .select({
      waiting: sql<number>`(count(*) filter (where ${quotes.status} = 'sent'))::int`,
      unanswered: sql<number>`(count(*) filter (where ${quotes.status} in ('rejected', 'expired') and ${inquiries.status} = 'quoted'))::int`,
    })
    .from(quotes)
    .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
    .where(visibleQuotes(actor));
  return row!;
}

export type MyQuoteRow = Pick<
  QuoteRow,
  "id" | "number" | "versionNumber" | "status" | "title" | "total" | "validUntil" | "sentAt"
> & { isAnswerable: boolean };

const myColumns = {
  id: quotes.id,
  number: quotes.number,
  versionNumber: quotes.versionNumber,
  status: quotes.status,
  title: quotes.title,
  total: quotes.total,
  validUntil: quotes.validUntil,
  sentAt: quotes.sentAt,
  isAnswerable,
};

/** 客户门户的报价列表。被替代的旧版不单独列出，从新版里可以翻看。 */
export async function listMyQuotes(
  actor: Actor,
  page: number,
): Promise<{ items: MyQuoteRow[]; pageCount: number }> {
  assertCustomer(actor);
  await claimInquiries(actor);
  const mine: SQL = and(visibleQuotes(actor), sql`${quotes.status} <> 'superseded'`)!;
  const db = getDb();
  const [[total], items] = await Promise.all([
    db
      .select({ value: count() })
      .from(quotes)
      .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
      .where(mine),
    db
      .select(myColumns)
      .from(quotes)
      .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
      .where(mine)
      .orderBy(desc(quotes.sentAt), desc(quotes.id))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return { items, pageCount: Math.ceil(total!.value / listLimits.pageSize) };
}

/** 等客户答复的报价，概览置顶（R7-11）。 */
export async function listAwaitingQuotes(actor: Actor): Promise<MyQuoteRow[]> {
  assertCustomer(actor);
  await claimInquiries(actor);
  return getDb()
    .select(myColumns)
    .from(quotes)
    .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
    .where(and(visibleQuotes(actor), isAnswerable))
    .orderBy(asc(quotes.validUntil))
    .limit(listLimits.pageSize);
}

/** 客户看自己的一份报价。内部备注、编制人、登记人和凭证都不返回（R7-T11）。 */
export async function getMyQuote(actor: Actor, quoteId: string) {
  assertCustomer(actor);
  await claimInquiries(actor);
  const [row] = await getDb()
    .select({
      ...contentColumns,
      inquiryId: quotes.inquiryId,
      inquiryNumber: inquiries.number,
      projectId: sql<string | null>`case when ${projects.customerId} = ${actor.userId} then ${projects.id} end`,
      isAnswerable,
    })
    .from(quotes)
    .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
    .leftJoin(projects, eq(projects.quoteId, quotes.id))
    .where(and(eq(quotes.id, quoteId), visibleQuotes(actor)));
  if (!row) throw notFound();
  const { answerNote, ...content } = row;
  const [find, versions] = await Promise.all([itemsOf([quoteId]), versionsOf(actor, row.inquiryId)]);
  return {
    ...content,
    // 线下确认的经过是员工写给内部看的，客户只看到自己写的拒绝原因
    answerNote: row.answerChannel === "customer" ? answerNote : null,
    items: find(quoteId),
    versions,
    previous: await previousOf(actor, versions, row.versionNumber),
  };
}
export type MyQuote = Awaited<ReturnType<typeof getMyQuote>>;

/** 客户的一条需求对应的最新报价，供需求详情引导过去。 */
export async function findMyLatestQuote(actor: Actor, inquiryId: string): Promise<string | null> {
  assertCustomer(actor);
  const [latest] = await versionsOf(actor, inquiryId);
  return latest?.id ?? null;
}
