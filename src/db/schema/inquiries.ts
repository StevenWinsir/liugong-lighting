import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  budgetRanges,
  buildingHeights,
  buildingTypes,
  followUpMethods,
  inquiryAttachmentTypes,
  projectAreas,
  serviceTypes,
} from "@/config/business";
import { inquiryWorkflow } from "@/config/workflow";
import { oneOf, softDelete, timestamps } from "./columns";
import { files } from "./files";
import { users } from "./identity";

/** 询单。状态只能由 inquiry 模块的状态变更入口修改（handoff 10.1）。 */
export const inquiries = pgTable(
  "inquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: varchar("number", { length: 30 }).notNull().unique(),
    /** 未登录提交时为空，客户用同一邮箱登录后归并（13.3） */
    customerId: uuid("customer_id").references(() => users.id),
    contactName: varchar("contact_name", { length: 50 }).notNull(),
    /** 统一小写，归并时与账号邮箱比对。员工代录入时客户可能没有邮箱 */
    email: varchar("email", { length: 254 }),
    phone: varchar("phone", { length: 30 }).notNull(),
    projectName: varchar("project_name", { length: 100 }),
    buildingType: varchar("building_type", { length: 30 })
      .$type<keyof typeof buildingTypes>()
      .notNull(),
    city: varchar("city", { length: 50 }).notNull(),
    height: varchar("height", { length: 30 }).$type<keyof typeof buildingHeights>(),
    area: varchar("area", { length: 30 }).$type<keyof typeof projectAreas>(),
    budgetRange: varchar("budget_range", { length: 30 }).$type<keyof typeof budgetRanges>(),
    expectedDate: date("expected_date"),
    description: text("description").notNull().default(""),
    status: varchar("status", { length: 20 })
      .$type<keyof typeof inquiryWorkflow>()
      .notNull()
      .default("new"),
    /** 进入当前状态的时间，用于判断待补充资料是否超期 */
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    /** 待补充资料时写给客户看的所缺内容 */
    missingInfo: varchar("missing_info", { length: 500 }),
    /** 关闭或无效的原因代码，重新打开后清空；历次原因在状态历史里 */
    closeReason: varchar("close_reason", { length: 30 }),
    assigneeId: uuid("assignee_id").references(() => users.id),
    /** 最近一次跟进约定的下次跟进日期，工作台据此提醒 */
    nextFollowUpOn: date("next_follow_up_on"),
    /** 从哪个页面进入表单，站内路径 */
    sourcePage: varchar("source_page", { length: 200 }),
    /** 代客户录入的员工，客户自己提交时为空 */
    enteredBy: uuid("entered_by").references(() => users.id),
    /** 页面生成的提交编号，双击和刷新重复提交时相同 */
    submissionKey: uuid("submission_key").notNull().unique(),
    /** 邮箱和内容的哈希，用来识别换了页面的重复提交 */
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    /** 去除个人信息的时间：客户注销，或没有成交满保留期（R8-07、D8） */
    anonymizedAt: timestamp("anonymized_at", { withTimezone: true }),
    /** 并发版本号，保存时比对 */
    version: integer("version").notNull().default(1),
    ...timestamps,
    ...softDelete,
  },
  (table) => [
    check("inquiries_email_lowercase", sql`${table.email} = lower(btrim(${table.email}))`),
    check("inquiries_building_type_valid", oneOf(table.buildingType, buildingTypes)),
    // 选填项为空时结果是 null，按约束规则视为通过
    check("inquiries_height_valid", oneOf(table.height, buildingHeights)),
    check("inquiries_area_valid", oneOf(table.area, projectAreas)),
    check("inquiries_budget_valid", oneOf(table.budgetRange, budgetRanges)),
    check("inquiries_status_valid", oneOf(table.status, inquiryWorkflow)),
    check(
      "inquiries_missing_info_present",
      sql`${table.status} <> 'awaiting_info' or ${table.missingInfo} is not null`,
    ),
    check(
      "inquiries_close_reason_present",
      sql`(${table.status} in ('closed', 'invalid')) = (${table.closeReason} is not null)`,
    ),
    index("inquiries_created_index").on(table.createdAt),
    index("inquiries_status_index").on(table.status, table.createdAt),
    index("inquiries_assignee_index").on(table.assigneeId, table.status, table.createdAt),
    index("inquiries_customer_index").on(table.customerId, table.createdAt),
    index("inquiries_email_index").on(table.email, table.createdAt),
    index("inquiries_follow_up_index").on(table.nextFollowUpOn),
    index("inquiries_entered_by_index").on(table.enteredBy),
    index("inquiries_content_index").on(table.contentHash, table.createdAt),
    // 后台搜索：编号、项目名称、联系人、城市、电话、邮箱
    index("inquiries_search_index").using(
      "gin",
      table.number.op("gin_trgm_ops"),
      table.projectName.op("gin_trgm_ops"),
      table.contactName.op("gin_trgm_ops"),
      table.city.op("gin_trgm_ops"),
      table.phone.op("gin_trgm_ops"),
      table.email.op("gin_trgm_ops"),
    ),
  ],
);

const inquiryId = () =>
  uuid("inquiry_id")
    .notNull()
    .references(() => inquiries.id);

export const inquiryServices = pgTable(
  "inquiry_services",
  {
    inquiryId: inquiryId(),
    serviceType: varchar("service_type", { length: 40 }).$type<keyof typeof serviceTypes>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.inquiryId, table.serviceType] }),
    check("inquiry_services_type_valid", oneOf(table.serviceType, serviceTypes)),
    index("inquiry_services_type_index").on(table.serviceType),
  ],
);

/** 询单附件。申请上传时就登记；文件没有通过校验或已删除的不展示。 */
export const inquiryAttachments = pgTable(
  "inquiry_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inquiryId: inquiryId(),
    fileId: uuid("file_id")
      .notNull()
      .unique()
      .references(() => files.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 20 })
      .$type<keyof typeof inquiryAttachmentTypes>()
      .notNull(),
    ...timestamps,
  },
  (table) => [
    check("inquiry_attachments_category_valid", oneOf(table.category, inquiryAttachmentTypes)),
    index("inquiry_attachments_inquiry_index").on(table.inquiryId, table.createdAt),
  ],
);

/** 跟进记录，仅工作室内部可见。 */
export const inquiryFollowUps = pgTable(
  "inquiry_follow_ups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inquiryId: inquiryId(),
    method: varchar("method", { length: 20 }).$type<keyof typeof followUpMethods>().notNull(),
    content: varchar("content", { length: 2000 }).notNull(),
    nextFollowUpOn: date("next_follow_up_on"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    /** 发送作品说明时，当时文本的版本号和全文，便于日后核对客户看到的是哪一版（R6-13） */
    statementVersion: varchar("statement_version", { length: 40 }),
    statementText: text("statement_text"),
    ...timestamps,
  },
  (table) => [
    check("inquiry_follow_ups_method_valid", oneOf(table.method, followUpMethods)),
    check(
      "inquiry_follow_ups_statement_complete",
      sql`(${table.method} = 'statement') = (${table.statementVersion} is not null and ${table.statementText} is not null)`,
    ),
    index("inquiry_follow_ups_inquiry_index").on(table.inquiryId, table.createdAt),
    index("inquiry_follow_ups_author_index").on(table.createdBy),
  ],
);
