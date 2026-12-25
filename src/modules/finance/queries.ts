import { and, asc, count, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { listLimits } from "@/config/limits";
import {
  contractFiles,
  contracts,
  files,
  invoices,
  paymentPlans,
  paymentRecords,
  paymentVouchers,
  projects,
  quotes,
  users,
} from "@/db/schema";
import { isReleased, isSettled } from "@/modules/file";
import type { Actor } from "@/modules/identity";
import { today } from "@/server/dates";
import { getDb } from "@/server/db";
import { assertCustomer, assertFinanceManager, notFound, receivedOf, visibleFinance } from "./access";
import { profileOf } from "./invoices";

const nameOf = sql<string | null>`coalesce(nullif(${users.name}, ''), ${users.email})`;

/** 已终止的项目不再催收，不计入应收和逾期。条件要连接 projects。 */
const isCollectible = sql`projects.status <> 'terminated'`;

const plansOf = async (contractId: string) => {
  const rows = await getDb()
    .select({
      id: paymentPlans.id,
      name: paymentPlans.name,
      amount: paymentPlans.amount,
      condition: paymentPlans.condition,
      dueOn: paymentPlans.dueOn,
      received: receivedOf(sql`payment_plans.id`),
      isPastDue: sql<boolean>`coalesce(${paymentPlans.dueOn} < ${today}, false)`,
    })
    .from(paymentPlans)
    .where(eq(paymentPlans.contractId, contractId))
    .orderBy(asc(paymentPlans.position));
  return rows.map(({ isPastDue, ...plan }) => ({
    ...plan,
    outstanding: plan.amount - plan.received,
    isOverdue: isPastDue && plan.received < plan.amount,
  }));
};
export type PlanItem = Awaited<ReturnType<typeof plansOf>>[number];

const scansOf = (contractId: string) =>
  getDb()
    .select({ fileId: files.id, name: files.originalName, size: files.size })
    .from(contractFiles)
    .innerJoin(files, eq(files.id, contractFiles.fileId))
    .where(and(eq(contractFiles.contractId, contractId), isNull(files.deletedAt)))
    .orderBy(asc(contractFiles.createdAt));

const recordsOf = (contractId: string) =>
  getDb()
    .select({
      id: paymentRecords.id,
      planId: paymentRecords.planId,
      planName: paymentPlans.name,
      amount: paymentRecords.amount,
      receivedOn: paymentRecords.receivedOn,
      payer: paymentRecords.payer,
      note: paymentRecords.note,
      reversesId: paymentRecords.reversesId,
      isReversed: sql<boolean>`exists (select 1 from payment_records r where r.reverses_id = ${paymentRecords}.id)`,
      recordedBy: nameOf,
      createdAt: paymentRecords.createdAt,
    })
    .from(paymentRecords)
    .innerJoin(paymentPlans, eq(paymentPlans.id, paymentRecords.planId))
    .innerJoin(users, eq(users.id, paymentRecords.recordedBy))
    .where(eq(paymentPlans.contractId, contractId))
    .orderBy(asc(paymentRecords.createdAt), asc(paymentRecords.id));
export type RecordItem = Awaited<ReturnType<typeof recordsOf>>[number];

const invoicesOf = (projectId: string) =>
  getDb()
    .select({
      id: invoices.id,
      status: invoices.status,
      title: invoices.title,
      taxNumber: invoices.taxNumber,
      amount: invoices.amount,
      number: invoices.number,
      issuedOn: invoices.issuedOn,
      voidReason: invoices.voidReason,
      fileId: invoices.fileId,
      fileName: files.originalName,
      fileSize: files.size,
      createdAt: invoices.createdAt,
    })
    .from(invoices)
    .leftJoin(files, eq(files.id, invoices.fileId))
    .where(eq(invoices.projectId, projectId))
    .orderBy(desc(invoices.createdAt));
export type InvoiceItem = Awaited<ReturnType<typeof invoicesOf>>[number];

const summarize = (plans: readonly PlanItem[], amount: number) => {
  const received = plans.reduce((sum, plan) => sum + plan.received, 0);
  const overdue = plans.reduce((sum, plan) => sum + (plan.isOverdue ? plan.outstanding : 0), 0);
  return { amount, received, outstanding: amount - received, overdue };
};

const contractColumns = {
  id: contracts.id,
  number: contracts.number,
  amount: contracts.amount,
  signedOn: contracts.signedOn,
  version: contracts.version,
};

async function projectOf(actor: Actor, projectId: string) {
  const [row] = await getDb()
    .select({
      id: projects.id,
      number: projects.number,
      name: projects.name,
      status: projects.status,
      customerId: projects.customerId,
      recipient: quotes.recipient,
      quoteTotal: quotes.total,
      paymentMilestones: quotes.paymentMilestones,
      settled: isSettled(),
      released: isReleased(),
    })
    .from(projects)
    .innerJoin(quotes, eq(quotes.id, projects.quoteId))
    .where(and(eq(projects.id, projectId), visibleFinance(actor)));
  if (!row) throw notFound();
  const [contract] = await getDb().select(contractColumns).from(contracts).where(eq(contracts.projectId, projectId));
  return { row, contract };
}

/** 后台：一个项目的合同、收款、凭证和发票。还没有登记合同时，给出按报价算好的初始内容。 */
export async function getProjectFinance(actor: Actor, projectId: string) {
  assertFinanceManager(actor);
  const { row, contract } = await projectOf(actor, projectId);
  const { customerId, quoteTotal, paymentMilestones, ...project } = row;
  const [plans, scans, records, vouchers, invoiceRows, invoiceProfile] = await Promise.all([
    contract ? plansOf(contract.id) : [],
    contract ? scansOf(contract.id) : [],
    contract ? recordsOf(contract.id) : [],
    contract
      ? getDb()
          .select({
            recordId: paymentVouchers.recordId,
            fileId: files.id,
            name: files.originalName,
            size: files.size,
          })
          .from(paymentVouchers)
          .innerJoin(files, eq(files.id, paymentVouchers.fileId))
          .innerJoin(paymentRecords, eq(paymentRecords.id, paymentVouchers.recordId))
          .innerJoin(paymentPlans, eq(paymentPlans.id, paymentRecords.planId))
          .where(eq(paymentPlans.contractId, contract.id))
          .orderBy(asc(paymentVouchers.createdAt))
      : [],
    invoicesOf(projectId),
    customerId ? profileOf(customerId) : null,
  ]);
  return {
    project,
    contract: contract ? { ...contract, scans, ...summarize(plans, contract.amount) } : null,
    /** 报价的付款节点，登记合同时带入 */
    draft: { amount: quoteTotal, plans: paymentMilestones.map(({ name, amount }) => ({ name, amount })) },
    plans,
    records: records.map((record) => ({ ...record, vouchers: vouchers.filter(({ recordId }) => recordId === record.id) })),
    invoices: invoiceRows,
    invoiceProfile,
  };
}
export type ProjectFinance = Awaited<ReturnType<typeof getProjectFinance>>;

/** 客户：自己项目的合同、收款进度和发票。登记人、备注、凭证、作废原因都不返回。 */
export async function getMyProjectFinance(actor: Actor, projectId: string) {
  assertCustomer(actor);
  const { contract } = await projectOf(actor, projectId);
  if (!contract) return null;
  const [plans, scans, records, invoiceRows] = await Promise.all([
    plansOf(contract.id),
    scansOf(contract.id),
    recordsOf(contract.id),
    invoicesOf(projectId),
  ]);
  return {
    number: contract.number,
    signedOn: contract.signedOn,
    ...summarize(plans, contract.amount),
    scans,
    plans,
    records: records.map(({ id, planName, amount, receivedOn, payer, reversesId, isReversed }) => ({
      id,
      planName,
      amount,
      receivedOn,
      payer,
      isReversal: reversesId !== null,
      isReversed,
    })),
    invoices: invoiceRows
      .filter(({ status }) => status !== "voided")
      .map(({ id, status, title, amount, number, issuedOn, fileId, fileName, fileSize }) => ({
        id,
        status,
        title,
        amount,
        number,
        issuedOn,
        file: fileId && fileName && fileSize ? { fileId, name: fileName, size: fileSize } : null,
      })),
  };
}
export type MyProjectFinance = NonNullable<Awaited<ReturnType<typeof getMyProjectFinance>>>;

const stateKeys = ["open", "overdue", "settled"] as const;
export type PaymentState = (typeof stateKeys)[number];

/** 列表的网址参数，非法值回退到默认值（handoff 4.5）。默认只看还没收齐的。 */
export const paymentListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  state: z.enum(stateKeys).catch("open"),
  q: z.string().trim().max(100).optional().catch(undefined),
});
export type PaymentListQuery = z.output<typeof paymentListSchema>;

/** 每个节点的实收，一次汇总好再连接，不逐行计算。 */
const receipts = () =>
  getDb()
    .select({ planId: paymentRecords.planId, received: sql<number>`sum(${paymentRecords.amount})`.as("received") })
    .from(paymentRecords)
    .groupBy(paymentRecords.planId)
    .as("receipts");

/** 应收、已收、未收、逾期。看板、收款页和导出用同一份口径（R8-T4）。 */
export async function getReceivables(actor: Actor) {
  assertFinanceManager(actor);
  const paid = receipts();
  const outstanding = sql`(${paymentPlans.amount} - coalesce(${paid.received}, 0))`;
  const sum = (value: SQL, condition?: SQL) =>
    sql<number>`coalesce(sum(${value})${condition ? sql` filter (where ${condition})` : sql``}, 0)`.mapWith(Number);
  const [[row], [missing]] = await Promise.all([
    getDb()
      .select({
        contracted: sum(sql`${paymentPlans.amount}`),
        received: sum(sql`coalesce(${paid.received}, 0)`),
        outstanding: sum(outstanding),
        overdue: sum(outstanding, sql`${paymentPlans.dueOn} < ${today}`),
        overdueCount: sql<number>`(count(*) filter (where ${paymentPlans.dueOn} < ${today} and ${outstanding} > 0))::int`,
      })
      .from(paymentPlans)
      .innerJoin(contracts, eq(contracts.id, paymentPlans.contractId))
      .innerJoin(projects, eq(projects.id, contracts.projectId))
      .leftJoin(paid, eq(paid.planId, paymentPlans.id))
      .where(and(isNull(projects.deletedAt), isCollectible)),
    getDb()
      .select({ total: count() })
      .from(projects)
      .leftJoin(contracts, eq(contracts.projectId, projects.id))
      .where(
        and(
          isNull(projects.deletedAt),
          isNull(contracts.id),
          inArray(projects.status, ["pending", "in_progress", "paused", "delivered"]),
        ),
      ),
  ]);
  return { ...row!, missingContracts: missing!.total };
}
export type Receivables = Awaited<ReturnType<typeof getReceivables>>;

/** 收款节点列表：待收、逾期、已收清。 */
export async function listPayments(actor: Actor, { page, state, q }: PaymentListQuery) {
  assertFinanceManager(actor);
  const db = getDb();
  const paid = receipts();
  const outstanding = sql<number>`(${paymentPlans.amount} - coalesce(${paid.received}, 0))`.mapWith(Number);
  const isOverdue = sql<boolean>`coalesce(${paymentPlans.dueOn} < ${today} and ${outstanding} > 0, false)`;
  const pattern = q && `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const conditions: Record<PaymentState, SQL> = {
    open: sql`${outstanding} > 0`,
    overdue: isOverdue,
    settled: sql`${outstanding} <= 0`,
  };
  const matched = and(
    isNull(projects.deletedAt),
    isCollectible,
    pattern
      ? or(...[projects.number, projects.name, contracts.number, quotes.recipient].map((column) => sql`${column} ilike ${pattern}`))
      : undefined,
  );
  const [[counts], items] = await Promise.all([
    db
      .select({
        open: sql<number>`(count(*) filter (where ${conditions.open}))::int`,
        overdue: sql<number>`(count(*) filter (where ${conditions.overdue}))::int`,
        settled: sql<number>`(count(*) filter (where ${conditions.settled}))::int`,
      })
      .from(paymentPlans)
      .innerJoin(contracts, eq(contracts.id, paymentPlans.contractId))
      .innerJoin(projects, eq(projects.id, contracts.projectId))
      .innerJoin(quotes, eq(quotes.id, projects.quoteId))
      .leftJoin(paid, eq(paid.planId, paymentPlans.id))
      .where(matched),
    db
      .select({
        id: paymentPlans.id,
        name: paymentPlans.name,
        amount: paymentPlans.amount,
        dueOn: paymentPlans.dueOn,
        outstanding,
        isOverdue,
        contractNumber: contracts.number,
        projectId: projects.id,
        projectNumber: projects.number,
        projectName: projects.name,
        projectStatus: projects.status,
        recipient: quotes.recipient,
      })
      .from(paymentPlans)
      .innerJoin(contracts, eq(contracts.id, paymentPlans.contractId))
      .innerJoin(projects, eq(projects.id, contracts.projectId))
      .innerJoin(quotes, eq(quotes.id, projects.quoteId))
      .leftJoin(paid, eq(paid.planId, paymentPlans.id))
      .where(and(matched, conditions[state]))
      // 没有写应收日期的排在最后
      .orderBy(
        state === "settled" ? sql`${paymentPlans.dueOn} desc nulls last` : sql`${paymentPlans.dueOn} asc nulls last`,
        desc(contracts.createdAt),
        asc(paymentPlans.position),
        asc(paymentPlans.id),
      )
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return { items, counts: counts!, pageCount: Math.ceil(counts![state] / listLimits.pageSize) };
}
export type PaymentRow = Awaited<ReturnType<typeof listPayments>>["items"][number];
