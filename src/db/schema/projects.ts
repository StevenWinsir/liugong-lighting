import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  answerChannels,
  deliverableFileKinds,
  deliverableTypes,
  projectRoles,
} from "@/config/business";
import { deliverableWorkflow, projectWorkflow } from "@/config/workflow";
import { oneOf, softDelete, timestamps } from "./columns";
import { files } from "./files";
import { users } from "./identity";
import { inquiries } from "./inquiries";
import { quotes } from "./quotes";

const time = (name: string) => timestamp(name, { withTimezone: true });

/** 项目。只能由接受报价产生，一份报价只对应一个项目（handoff 10.3）。 */
export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: varchar("number", { length: 30 }).notNull().unique(),
    inquiryId: uuid("inquiry_id")
      .notNull()
      .references(() => inquiries.id),
    quoteId: uuid("quote_id")
      .notNull()
      .unique()
      .references(() => quotes.id),
    /** 线下确认且客户还没登录过时为空，客户用询单上的邮箱登录后归并（13.3） */
    customerId: uuid("customer_id").references(() => users.id),
    name: varchar("name", { length: 100 }).notNull(),
    status: varchar("status", { length: 20 })
      .$type<keyof typeof projectWorkflow>()
      .notNull()
      .default("pending"),
    statusChangedAt: time("status_changed_at").notNull().defaultNow(),
    managerId: uuid("manager_id").references(() => users.id),
    plannedStartOn: date("planned_start_on"),
    plannedDeliveryOn: date("planned_delivery_on"),
    /** 转为已交付的日期；退回进行中后清空 */
    deliveredOn: date("delivered_on"),
    /** 累计暂停天数，不计入工期 */
    pausedDays: integer("paused_days").notNull().default(0),
    /** 终止或完结时，款项怎么处理的说明，仅内部可见 */
    settlementNote: varchar("settlement_note", { length: 500 }),
    version: integer("version").notNull().default(1),
    ...timestamps,
    ...softDelete,
  },
  (table) => [
    check("projects_status_valid", oneOf(table.status, projectWorkflow)),
    check(
      "projects_settlement_present",
      sql`${table.status} not in ('completed', 'terminated') or ${table.settlementNote} is not null`,
    ),
    index("projects_status_index").on(table.status, table.createdAt),
    index("projects_customer_index").on(table.customerId, table.createdAt),
    index("projects_manager_index").on(table.managerId, table.status),
    index("projects_inquiry_index").on(table.inquiryId),
    index("projects_delivery_index").on(table.status, table.plannedDeliveryOn),
  ],
);

const projectId = () =>
  uuid("project_id")
    .notNull()
    .references(() => projects.id);

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: projectId(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: varchar("role", { length: 20 }).$type<keyof typeof projectRoles>().notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    check("project_members_role_valid", oneOf(table.role, projectRoles)),
    index("project_members_user_index").on(table.userId),
  ],
);

export const projectMilestones = pgTable(
  "project_milestones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: projectId(),
    name: varchar("name", { length: 60 }).notNull(),
    plannedOn: date("planned_on"),
    completedOn: date("completed_on"),
    position: integer("position").notNull(),
    ...timestamps,
  },
  (table) => [index("project_milestones_project_index").on(table.projectId, table.position)],
);

/** 成果项，例如“东立面效果图”。每项有多个版本。 */
export const deliverables = pgTable(
  "deliverables",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: projectId(),
    milestoneId: uuid("milestone_id").references(() => projectMilestones.id, {
      onDelete: "set null",
    }),
    type: varchar("type", { length: 30 }).$type<keyof typeof deliverableTypes>().notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    status: varchar("status", { length: 20 })
      .$type<keyof typeof deliverableWorkflow>()
      .notNull()
      .default("drafting"),
    statusChangedAt: time("status_changed_at").notNull().defaultNow(),
    /** 必交成果全部确认后，项目才能转为已交付 */
    isRequired: boolean("is_required").notNull().default(true),
    includedRevisions: integer("included_revisions").notNull(),
    /** 次数用完后由管理员放行增加的次数 */
    grantedRevisions: integer("granted_revisions").notNull().default(0),
    usedRevisions: integer("used_revisions").notNull().default(0),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    check("deliverables_type_valid", oneOf(table.type, deliverableTypes)),
    check("deliverables_status_valid", oneOf(table.status, deliverableWorkflow)),
    check(
      "deliverables_revisions_valid",
      sql`${table.includedRevisions} >= 0 and ${table.grantedRevisions} >= 0 and ${table.usedRevisions} between 0 and ${table.includedRevisions} + ${table.grantedRevisions}`,
    ),
    index("deliverables_project_index").on(table.projectId, table.createdAt),
    index("deliverables_status_index").on(table.status, table.statusChangedAt),
    index("deliverables_milestone_index").on(table.milestoneId),
  ],
);

/** 成果的一个版本。提交时间为空表示还在准备；提交后连同文件由数据库触发器锁定（迁移 0008）。 */
export const deliverableVersions = pgTable(
  "deliverable_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deliverableId: uuid("deliverable_id")
      .notNull()
      .references(() => deliverables.id),
    versionNumber: integer("version_number").notNull(),
    note: varchar("note", { length: 1000 }).notNull().default(""),
    submittedBy: uuid("submitted_by").references(() => users.id),
    submittedAt: time("submitted_at"),
    ...timestamps,
  },
  (table) => [
    unique("deliverable_versions_number_unique").on(table.deliverableId, table.versionNumber),
    uniqueIndex("deliverable_versions_one_draft")
      .on(table.deliverableId)
      .where(sql`${table.submittedAt} is null`),
    check(
      "deliverable_versions_submitted_complete",
      sql`(${table.submittedAt} is null) = (${table.submittedBy} is null)`,
    ),
    index("deliverable_versions_submitter_index").on(table.submittedBy),
  ],
);

export const deliverableFiles = pgTable(
  "deliverable_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => deliverableVersions.id),
    /** 没传完的文件被清理时一并删除登记；已提交版本的文件受触发器保护 */
    fileId: uuid("file_id")
      .notNull()
      .unique()
      .references(() => files.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 10 }).$type<keyof typeof deliverableFileKinds>().notNull(),
    ...timestamps,
  },
  (table) => [
    check("deliverable_files_kind_valid", oneOf(table.kind, deliverableFileKinds)),
    index("deliverable_files_version_index").on(table.versionId, table.createdAt),
  ],
);

/** 审核时这一版的每个文件，用来核对日后的文件没有变过。 */
export type ReviewedFile = {
  fileId: string;
  name: string;
  kind: keyof typeof deliverableFileKinds;
  size: number;
  /** COS 计算的 CRC64 */
  checksum: string;
};

/** 审核记录。只增不改，由数据库触发器保证。 */
export const deliverableReviews = pgTable(
  "deliverable_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => deliverableVersions.id),
    conclusion: varchar("conclusion", { length: 20 })
      .$type<"approved" | "changes_requested">()
      .notNull(),
    channel: varchar("channel", { length: 20 }).$type<keyof typeof answerChannels>().notNull(),
    /** 客户本人；线下确认时为登记的管理员 */
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id),
    ip: varchar("ip", { length: 45 }).notNull(),
    /** 线下确认的经过 */
    note: varchar("note", { length: 1000 }).notNull().default(""),
    files: jsonb("files").$type<ReviewedFile[]>().notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    check(
      "deliverable_reviews_conclusion_valid",
      oneOf(table.conclusion, ["approved", "changes_requested"]),
    ),
    check("deliverable_reviews_channel_valid", oneOf(table.channel, answerChannels)),
    index("deliverable_reviews_version_index").on(table.versionId, table.createdAt),
    index("deliverable_reviews_actor_index").on(table.actorId),
  ],
);

/** 修改意见。一次审核可以有多条，设计师逐条标记处理结果。 */
export const revisionComments = pgTable(
  "revision_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reviewId: uuid("review_id")
      .notNull()
      .references(() => deliverableReviews.id),
    position: integer("position").notNull(),
    content: varchar("content", { length: 1000 }).notNull(),
    resolvedAt: time("resolved_at"),
    resolvedBy: uuid("resolved_by").references(() => users.id),
    /** 怎么处理的，客户能看到 */
    resolution: varchar("resolution", { length: 1000 }),
    ...timestamps,
  },
  (table) => [
    unique("revision_comments_position_unique").on(table.reviewId, table.position),
    check(
      "revision_comments_resolution_complete",
      sql`(${table.resolvedAt} is null) = (${table.resolvedBy} is null) and (${table.resolvedAt} is null) = (${table.resolution} is null)`,
    ),
    index("revision_comments_resolver_index").on(table.resolvedBy),
  ],
);

/** 项目留言。仅内部可见的绝不返回给客户，在查询条件里过滤。 */
export const projectMessages = pgTable(
  "project_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: projectId(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id),
    content: text("content").notNull(),
    isInternal: boolean("is_internal").notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("project_messages_project_index").on(table.projectId, table.createdAt),
    index("project_messages_author_index").on(table.authorId),
  ],
);

/** 线下确认的凭证，例如签字扫描件、聊天截图。属于一份报价或一次成果审核。 */
export const offlineVouchers = pgTable(
  "offline_vouchers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteId: uuid("quote_id").references(() => quotes.id),
    reviewId: uuid("review_id").references(() => deliverableReviews.id),
    fileId: uuid("file_id")
      .notNull()
      .unique()
      .references(() => files.id),
    ...timestamps,
  },
  (table) => [
    check("offline_vouchers_one_owner", sql`num_nonnulls(${table.quoteId}, ${table.reviewId}) = 1`),
    index("offline_vouchers_quote_index").on(table.quoteId),
    index("offline_vouchers_review_index").on(table.reviewId),
  ],
);
