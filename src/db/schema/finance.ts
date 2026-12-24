import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { invoiceWorkflow } from "@/config/workflow";
import { oneOf, timestamps } from "./columns";
import { files } from "./files";
import { users } from "./identity";
import { projects } from "./projects";

/** 金额一律以分为单位的整数（handoff 4.7）。 */
const fen = (name: string) => bigint(name, { mode: "number" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const userId = (name: string) =>
  uuid(name)
    .notNull()
    .references(() => users.id);

/** 合同，一个项目一份。金额与各收款节点的合计由数据库在提交时再核对一次（迁移 0010）。 */
export const contracts = pgTable(
  "contracts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .unique()
      .references(() => projects.id),
    number: varchar("number", { length: 60 }).notNull().unique(),
    amount: fen("amount").notNull(),
    /** 还没签的可以先空着 */
    signedOn: date("signed_on"),
    createdBy: userId("created_by"),
    /** 并发版本号，保存时比对 */
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    check("contracts_amount_positive", sql`${table.amount} > 0`),
    index("contracts_created_by_index").on(table.createdBy),
  ],
);

const contractId = () =>
  uuid("contract_id")
    .notNull()
    .references(() => contracts.id);

/** 合同扫描件，客户能看到。 */
export const contractFiles = pgTable(
  "contract_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: contractId(),
    fileId: uuid("file_id")
      .notNull()
      .unique()
      .references(() => files.id),
    ...timestamps,
  },
  (table) => [index("contract_files_contract_index").on(table.contractId, table.createdAt)],
);

/** 收款计划的一个节点。比例、已收和是否逾期都由金额和收款登记算出，不另存，避免两处不一致。 */
export const paymentPlans = pgTable(
  "payment_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: contractId(),
    position: integer("position").notNull(),
    name: varchar("name", { length: 30 }).notNull(),
    amount: fen("amount").notNull(),
    /** 应收条件，例如“方案确认后 5 个工作日内”。客户会看到 */
    condition: varchar("condition", { length: 200 }).notNull().default(""),
    dueOn: date("due_on"),
    ...timestamps,
  },
  (table) => [
    check("payment_plans_amount_positive", sql`${table.amount} > 0`),
    index("payment_plans_contract_index").on(table.contractId, table.position),
    index("payment_plans_due_index").on(table.dueOn),
  ],
);

/**
 * 收款登记。只增不改，由数据库触发器保证；录错时写一条金额相反的冲销，再重新登记（handoff 11.4）。
 * 每个节点的实收合计不能小于 0，也不能超过应收，由数据库在写入时再核对一次。
 */
export const paymentRecords = pgTable(
  "payment_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => paymentPlans.id),
    /** 收款为正，冲销为负 */
    amount: fen("amount").notNull(),
    /** 到账日期 */
    receivedOn: date("received_on").notNull(),
    payer: varchar("payer", { length: 100 }).notNull(),
    /** 冲销的是哪一条。一条只能冲销一次 */
    reversesId: uuid("reverses_id")
      .unique()
      .references((): AnyPgColumn => paymentRecords.id),
    /** 备注，或冲销的原因，仅内部可见 */
    note: varchar("note", { length: 500 }).notNull().default(""),
    recordedBy: userId("recorded_by"),
    createdAt: createdAt(),
  },
  (table) => [
    check("payment_records_sign_valid", sql`(${table.amount} > 0) = (${table.reversesId} is null) and ${table.amount} <> 0`),
    index("payment_records_plan_index").on(table.planId, table.createdAt),
    index("payment_records_received_index").on(table.receivedOn),
    index("payment_records_recorder_index").on(table.recordedBy),
  ],
);

/** 收款凭证，例如银行回单，仅内部可见。随收款登记一起写入，之后不能改。 */
export const paymentVouchers = pgTable(
  "payment_vouchers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recordId: uuid("record_id")
      .notNull()
      .references(() => paymentRecords.id),
    fileId: uuid("file_id")
      .notNull()
      .unique()
      .references(() => files.id),
    createdAt: createdAt(),
  },
  (table) => [index("payment_vouchers_record_index").on(table.recordId)],
);

/** 客户自己填的开票信息，一位客户一份。 */
export const invoiceProfiles = pgTable("invoice_profiles", {
  customerId: uuid("customer_id")
    .primaryKey()
    .references(() => users.id),
  title: varchar("title", { length: 100 }).notNull(),
  taxNumber: varchar("tax_number", { length: 30 }).notNull(),
  /** 收件信息：电子发票发到邮箱，纸质发票寄到地址 */
  email: varchar("email", { length: 254 }),
  phone: varchar("phone", { length: 30 }),
  address: varchar("address", { length: 200 }),
  ...timestamps,
});

/** 发票。抬头和税号在登记时另存一份，客户以后改资料不影响已开的发票。 */
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    status: varchar("status", { length: 20 })
      .$type<keyof typeof invoiceWorkflow>()
      .notNull()
      .default("pending"),
    title: varchar("title", { length: 100 }).notNull(),
    taxNumber: varchar("tax_number", { length: 30 }).notNull(),
    amount: fen("amount").notNull(),
    /** 发票号码和开票日期，开具后填写 */
    number: varchar("number", { length: 60 }),
    issuedOn: date("issued_on"),
    fileId: uuid("file_id")
      .unique()
      .references(() => files.id),
    /** 作废的原因，仅内部可见 */
    voidReason: varchar("void_reason", { length: 500 }),
    createdBy: userId("created_by"),
    ...timestamps,
  },
  (table) => [
    check("invoices_status_valid", oneOf(table.status, invoiceWorkflow)),
    check("invoices_amount_positive", sql`${table.amount} > 0`),
    check(
      "invoices_issued_complete",
      sql`${table.status} <> 'issued' or (${table.number} is not null and ${table.issuedOn} is not null and ${table.fileId} is not null)`,
    ),
    check("invoices_void_reason_present", sql`(${table.status} = 'voided') = (${table.voidReason} is not null)`),
    index("invoices_project_index").on(table.projectId, table.createdAt),
    index("invoices_created_by_index").on(table.createdBy),
  ],
);

/**
 * 管理员放行正式版（handoff 10.6、D4）。没有结清时提前开放；
 * 或项目完结超过保留期后重新开放，这时写明开放到哪天（D7）。
 */
export const finalReleases = pgTable(
  "final_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    reason: varchar("reason", { length: 500 }).notNull(),
    /** 最后一个可以下载的日子；为空时跟随项目的保留期 */
    until: date("until"),
    releasedBy: userId("released_by"),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => users.id),
  },
  (table) => [
    check("final_releases_revoked_complete", sql`(${table.revokedAt} is null) = (${table.revokedBy} is null)`),
    index("final_releases_project_index").on(table.projectId, table.createdAt),
    index("final_releases_released_by_index").on(table.releasedBy),
    index("final_releases_revoked_by_index").on(table.revokedBy),
  ],
);
