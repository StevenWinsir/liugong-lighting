import { and, asc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";
import { budgetRanges, buildingHeights, buildingTypes, projectAreas } from "@/config/business";
import { exportLimits } from "@/config/limits";
import { site } from "@/config/site";
import { inquiryWorkflow, projectWorkflow } from "@/config/workflow";
import { contracts, inquiries, paymentPlans, paymentRecords, projects, quotes, users } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { authorize, type Actor } from "@/modules/identity";
import { businessDay } from "@/server/dates";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { createXlsx, type Cell, type Column } from "@/server/xlsx";
import { exportKinds, type ExportKind, type ExportQuery } from "./rules";

type Range = Pick<ExportQuery, "from" | "to">;
type Sheet = { columns: Column[]; rows: Cell[][] };

const nameOf = (user: typeof users) => sql<string | null>`coalesce(nullif(${user.name}, ''), ${user.email})`;
const timeOf = (column: AnyPgColumn) =>
  sql<string>`to_char(${column} at time zone ${site.timeZone}, 'YYYY-MM-DD HH24:MI')`;
const yuan = (fen: number | null): number | null => (fen === null ? null : fen / 100);

/** 起止日期都包含在内，按业务时区。 */
const createdIn = (column: AnyPgColumn, { from, to }: Range) =>
  and(
    from ? gte(column, sql`(${from}::date::timestamp at time zone ${site.timeZone})`) : undefined,
    to ? lt(column, sql`((${to}::date + 1)::timestamp at time zone ${site.timeZone})`) : undefined,
  );

async function inquirySheet(range: Range): Promise<Sheet> {
  const rows = await getDb()
    .select({
      number: inquiries.number,
      createdAt: timeOf(inquiries.createdAt),
      status: inquiries.status,
      contactName: inquiries.contactName,
      phone: inquiries.phone,
      email: inquiries.email,
      projectName: inquiries.projectName,
      buildingType: inquiries.buildingType,
      city: inquiries.city,
      height: inquiries.height,
      area: inquiries.area,
      budgetRange: inquiries.budgetRange,
      expectedDate: inquiries.expectedDate,
      assignee: nameOf(users),
      description: inquiries.description,
    })
    .from(inquiries)
    .leftJoin(users, eq(users.id, inquiries.assigneeId))
    .where(and(isNull(inquiries.deletedAt), createdIn(inquiries.createdAt, range)))
    .orderBy(asc(inquiries.createdAt), asc(inquiries.id))
    .limit(exportLimits.maxRows + 1);
  return {
    columns: [
      { title: "编号", width: 16 },
      { title: "提交时间", width: 18 },
      { title: "状态" },
      { title: "联系人" },
      { title: "电话", width: 16 },
      { title: "邮箱", width: 26 },
      { title: "项目名称", width: 26 },
      { title: "建筑类型" },
      { title: "城市" },
      { title: "高度", width: 16 },
      { title: "面积", width: 20 },
      { title: "预算", width: 16 },
      { title: "期望日期" },
      { title: "负责人" },
      { title: "需求说明", width: 60 },
    ],
    rows: rows.map((row) => [
      row.number,
      row.createdAt,
      inquiryWorkflow[row.status].label,
      row.contactName,
      row.phone,
      row.email,
      row.projectName,
      buildingTypes[row.buildingType],
      row.city,
      row.height && buildingHeights[row.height],
      row.area && projectAreas[row.area],
      row.budgetRange && budgetRanges[row.budgetRange],
      row.expectedDate,
      row.assignee,
      row.description,
    ]),
  };
}

async function projectSheet(range: Range): Promise<Sheet> {
  const received = sql<number>`(
    select coalesce(sum(r.amount), 0) from payment_records r
    join payment_plans p on p.id = r.plan_id where p.contract_id = ${contracts}.id)`.mapWith(Number);
  const rows = await getDb()
    .select({
      number: projects.number,
      name: projects.name,
      status: projects.status,
      recipient: quotes.recipient,
      manager: nameOf(users),
      createdAt: timeOf(projects.createdAt),
      plannedStartOn: projects.plannedStartOn,
      plannedDeliveryOn: projects.plannedDeliveryOn,
      deliveredOn: projects.deliveredOn,
      quoteNumber: quotes.number,
      quoteTotal: quotes.total,
      contractNumber: contracts.number,
      contractAmount: contracts.amount,
      received,
    })
    .from(projects)
    .innerJoin(quotes, eq(quotes.id, projects.quoteId))
    .leftJoin(users, eq(users.id, projects.managerId))
    .leftJoin(contracts, eq(contracts.projectId, projects.id))
    .where(and(isNull(projects.deletedAt), createdIn(projects.createdAt, range)))
    .orderBy(asc(projects.createdAt), asc(projects.id))
    .limit(exportLimits.maxRows + 1);
  return {
    columns: [
      { title: "编号", width: 16 },
      { title: "项目名称", width: 30 },
      { title: "状态" },
      { title: "客户", width: 24 },
      { title: "负责人" },
      { title: "建立时间", width: 18 },
      { title: "计划开始" },
      { title: "计划交付" },
      { title: "交付日期" },
      { title: "报价编号", width: 16 },
      { title: "报价金额（元）", width: 16, money: true },
      { title: "合同编号", width: 18 },
      { title: "合同金额（元）", width: 16, money: true },
      { title: "已收（元）", width: 16, money: true },
      { title: "未收（元）", width: 16, money: true },
    ],
    rows: rows.map((row) => [
      row.number,
      row.name,
      projectWorkflow[row.status].label,
      row.recipient,
      row.manager,
      row.createdAt,
      row.plannedStartOn,
      row.plannedDeliveryOn,
      row.deliveredOn,
      row.quoteNumber,
      yuan(row.quoteTotal),
      row.contractNumber,
      yuan(row.contractAmount),
      row.contractAmount === null ? null : yuan(row.received),
      row.contractAmount === null ? null : yuan(row.contractAmount - row.received),
    ]),
  };
}

/** 每笔到账一行，冲销也单独一行，金额为负，合计才对得上。按到账日期筛选。 */
async function paymentSheet({ from, to }: Range): Promise<Sheet> {
  const recorder = alias(users, "recorder");
  const rows = await getDb()
    .select({
      receivedOn: paymentRecords.receivedOn,
      amount: paymentRecords.amount,
      isReversal: sql<boolean>`${paymentRecords.reversesId} is not null`,
      payer: paymentRecords.payer,
      note: paymentRecords.note,
      plan: paymentPlans.name,
      contractNumber: contracts.number,
      projectNumber: projects.number,
      projectName: projects.name,
      recordedBy: sql<string>`coalesce(nullif(${recorder.name}, ''), ${recorder.email})`,
      createdAt: timeOf(paymentRecords.createdAt),
    })
    .from(paymentRecords)
    .innerJoin(paymentPlans, eq(paymentPlans.id, paymentRecords.planId))
    .innerJoin(contracts, eq(contracts.id, paymentPlans.contractId))
    .innerJoin(projects, eq(projects.id, contracts.projectId))
    .innerJoin(recorder, eq(recorder.id, paymentRecords.recordedBy))
    .where(
      and(
        isNull(projects.deletedAt),
        from ? gte(paymentRecords.receivedOn, from) : undefined,
        to ? sql`${paymentRecords.receivedOn} <= ${to}` : undefined,
      ),
    )
    .orderBy(asc(paymentRecords.receivedOn), asc(paymentRecords.createdAt), asc(paymentRecords.id))
    .limit(exportLimits.maxRows + 1);
  return {
    columns: [
      { title: "到账日期" },
      { title: "类型" },
      { title: "金额（元）", width: 16, money: true },
      { title: "付款方", width: 26 },
      { title: "节点" },
      { title: "项目编号", width: 16 },
      { title: "项目名称", width: 30 },
      { title: "合同编号", width: 18 },
      { title: "备注", width: 40 },
      { title: "登记人" },
      { title: "登记时间", width: 18 },
    ],
    rows: rows.map((row) => [
      row.receivedOn,
      row.isReversal ? "冲销" : "收款",
      yuan(row.amount),
      row.payer,
      row.plan,
      row.projectNumber,
      row.projectName,
      row.contractNumber,
      row.note,
      row.recordedBy,
      row.createdAt,
    ]),
  };
}

const sheets: Record<ExportKind, (range: Range) => Promise<Sheet>> = {
  inquiries: inquirySheet,
  projects: projectSheet,
  payments: paymentSheet,
};

/** 导出 Excel（R8-06）。只有管理员能导出，每次都记入审计：谁、什么时候、导出了哪些、多少行。 */
export async function exportReport(
  actor: Actor,
  { kind, from, to }: ExportQuery,
  ip: string,
): Promise<{ name: string; body: Buffer<ArrayBuffer> }> {
  authorize(actor, "finance.manage");
  const { columns, rows } = await sheets[kind]({ from, to });
  if (rows.length > exportLimits.maxRows) {
    throw new AppError(
      "conflict",
      `一次最多导出 ${exportLimits.maxRows.toLocaleString("zh-CN")} 行，请选择较短的日期范围，分几次导出。`,
    );
  }
  const label = exportKinds[kind];
  const body = await createXlsx(label, columns, rows);
  await getDb().transaction((tx) =>
    recordAudit(tx, {
      actorId: actor.userId,
      action: "report.exported",
      objectType: "report",
      objectId: kind,
      changes: { from, to, rows: rows.length },
      ip,
    }),
  );
  return { name: `${label}-${businessDay().replaceAll("-", "")}.xlsx`, body };
}
