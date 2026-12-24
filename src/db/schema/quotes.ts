import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { answerChannels } from "@/config/business";
import { quoteWorkflow } from "@/config/workflow";
import { oneOf, timestamps } from "./columns";
import { files } from "./files";
import { users } from "./identity";
import { inquiries } from "./inquiries";

/** 金额一律以分为单位的整数（handoff 4.7）。 */
const fen = (name: string) => bigint(name, { mode: "number" });

/** 付款节点。金额由服务端按比例算好，最后一个节点取余数，合计必等于总额。 */
export type PaymentMilestone = { name: string; percent: number; amount: number };

/**
 * 报价的一个版本。同一询单的各版本共用一个编号，靠版本号区分。
 * 发送后内容由数据库触发器锁定，只有答复、PDF 和状态可以再写（迁移 0008）。
 */
export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inquiryId: uuid("inquiry_id")
      .notNull()
      .references(() => inquiries.id),
    number: varchar("number", { length: 30 }).notNull(),
    /** 第几版，从 1 开始 */
    versionNumber: integer("version_number").notNull(),
    status: varchar("status", { length: 20 })
      .$type<keyof typeof quoteWorkflow>()
      .notNull()
      .default("draft"),
    /** 报价单上的项目名称和客户名称，建草稿时从询单带入 */
    title: varchar("title", { length: 100 }).notNull(),
    recipient: varchar("recipient", { length: 100 }).notNull(),
    subtotal: fen("subtotal").notNull(),
    discount: fen("discount").notNull(),
    /** 税率，单位为万分之一：6% 存 600。草稿可以先不填，发送前必须填（D9） */
    taxRate: integer("tax_rate"),
    tax: fen("tax").notNull(),
    total: fen("total").notNull(),
    validDays: integer("valid_days").notNull(),
    /** 最后一个有效日，发送时按有效天数算出 */
    validUntil: date("valid_until"),
    paymentMilestones: jsonb("payment_milestones").$type<PaymentMilestone[]>().notNull(),
    includedRevisions: integer("included_revisions").notNull(),
    /** 时间安排：各阶段的完成日期（D14） */
    schedule: varchar("schedule", { length: 1000 }).notNull().default(""),
    notes: text("notes").notNull().default(""),
    /** 内部备注，绝不返回给客户 */
    internalNote: varchar("internal_note", { length: 1000 }).notNull().default(""),
    /** 发送时的作品说明版本和全文，作为附注（9.2） */
    statementVersion: varchar("statement_version", { length: 40 }),
    statementText: text("statement_text"),
    pdfFileId: uuid("pdf_file_id").references(() => files.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    sentBy: uuid("sent_by").references(() => users.id),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    answerChannel: varchar("answer_channel", { length: 20 }).$type<keyof typeof answerChannels>(),
    /** 客户本人；线下确认时为登记的管理员 */
    answeredBy: uuid("answered_by").references(() => users.id),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    answerIp: varchar("answer_ip", { length: 45 }),
    /** 拒绝的原因，或线下确认的经过 */
    answerNote: varchar("answer_note", { length: 1000 }),
    /** 并发版本号，保存时比对 */
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    unique("quotes_inquiry_version_unique").on(table.inquiryId, table.versionNumber),
    unique("quotes_number_version_unique").on(table.number, table.versionNumber),
    // 同一询单最多一份草稿、一份有效的已发送报价、一份已接受（handoff 10.3）
    ...(["draft", "sent", "accepted"] as const).map((status) =>
      uniqueIndex(`quotes_one_${status}`)
        .on(table.inquiryId)
        .where(sql`${table.status} = ${sql.raw(`'${status}'`)}`),
    ),
    check("quotes_status_valid", oneOf(table.status, quoteWorkflow)),
    check("quotes_channel_valid", oneOf(table.answerChannel, answerChannels)),
    check(
      "quotes_amounts_valid",
      sql`${table.subtotal} >= 0 and ${table.discount} between 0 and ${table.subtotal} and ${table.tax} >= 0 and ${table.total} = ${table.subtotal} - ${table.discount} + ${table.tax}`,
    ),
    check(
      "quotes_sent_complete",
      sql`${table.status} in ('draft', 'voided') or (${table.taxRate} is not null and ${table.validUntil} is not null and ${table.sentAt} is not null and ${table.sentBy} is not null and ${table.statementText} is not null and ${table.statementVersion} is not null)`,
    ),
    check(
      "quotes_answer_complete",
      sql`${table.status} not in ('accepted', 'rejected') or (${table.answerChannel} is not null and ${table.answeredBy} is not null and ${table.answeredAt} is not null and ${table.answerIp} is not null)`,
    ),
    index("quotes_status_index").on(table.status, table.createdAt),
    index("quotes_valid_until_index").on(table.status, table.validUntil),
    index("quotes_pdf_index").on(table.pdfFileId),
    index("quotes_created_by_index").on(table.createdBy),
    index("quotes_sent_by_index").on(table.sentBy),
    index("quotes_answered_by_index").on(table.answeredBy),
  ],
);

export const quoteItems = pgTable(
  "quote_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    description: varchar("description", { length: 1000 }).notNull().default(""),
    /** 最多两位小数。用字符串读写，不经过浮点数 */
    quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
    unit: varchar("unit", { length: 20 }).notNull(),
    unitPrice: fen("unit_price").notNull(),
    /** 数量乘单价，四舍五入到分 */
    amount: fen("amount").notNull(),
    ...timestamps,
  },
  (table) => [
    unique("quote_items_position_unique").on(table.quoteId, table.position),
    check(
      "quote_items_amount_valid",
      sql`${table.quantity} > 0 and ${table.unitPrice} >= 0 and ${table.amount} = round(${table.quantity} * ${table.unitPrice})`,
    ),
  ],
);
