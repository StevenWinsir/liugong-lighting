import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  assetPlacements,
  buildingTypes,
  deliverableTypes,
  workScoreRange,
  workTypes,
} from "@/config/business";
import { oneOf, softDelete, timestamps } from "./columns";
import { files } from "./files";
import { users } from "./identity";

const id = () => uuid("id").primaryKey().defaultRandom();
const sortOrder = () => integer("sort_order").notNull().default(0);
const isPublished = () => boolean("is_published").notNull().default(false);
const strings = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);

export const services = pgTable(
  "services",
  {
    id: id(),
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    name: varchar("name", { length: 50 }).notNull(),
    summary: varchar("summary", { length: 200 }).notNull(),
    body: text("body").notNull().default(""),
    /** 你会得到什么 */
    receives: strings("receives"),
    /** 适用情况、所需资料、常见周期（handoff R5-02） */
    suitableFor: strings("suitable_for"),
    materials: strings("materials"),
    duration: varchar("duration", { length: 300 }).notNull().default(""),
    sortOrder: sortOrder(),
    isPublished: isPublished(),
    ...timestamps,
    ...softDelete,
  },
  (table) => [index("services_list_index").on(table.isPublished, table.sortOrder)],
);

export const faqs = pgTable(
  "faqs",
  {
    id: id(),
    /** 基础数据用它判断是否已写入，后台新增的条目为空 */
    seedKey: varchar("seed_key", { length: 50 }).unique(),
    question: varchar("question", { length: 200 }).notNull(),
    answer: text("answer").notNull(),
    sortOrder: sortOrder(),
    isPublished: isPublished(),
    ...timestamps,
    ...softDelete,
  },
  (table) => [index("faqs_list_index").on(table.isPublished, table.sortOrder)],
);

/** 成果清单的一行，例如“立面灯位图 4 张” */
export type DeliverableLine = { name: string; count: number; unit: string };

const fileId = (name = "file_id") => uuid(name).references(() => files.id);

export const works = pgTable(
  "works",
  {
    id: id(),
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    title: varchar("title", { length: 80 }).notNull(),
    type: varchar("type", { length: 20 }).$type<keyof typeof workTypes>().notNull(),
    buildingType: varchar("building_type", { length: 30 })
      .$type<keyof typeof buildingTypes>()
      .notNull(),
    summary: varchar("summary", { length: 200 }).notNull().default(""),
    body: text("body").notNull().default(""),
    designPoints: strings("design_points"),
    /** 详情页参数表（handoff 9.8） */
    scale: varchar("scale", { length: 200 }).notNull().default(""),
    facadeMaterials: varchar("facade_materials", { length: 200 }).notNull().default(""),
    designScope: varchar("design_scope", { length: 200 }).notNull().default(""),
    colorTemperature: varchar("color_temperature", { length: 100 }).notNull().default(""),
    scenes: strings("scenes"),
    /** 这套作品包含的全部图纸，包括没有放到网上的 */
    deliverableList: jsonb("deliverable_list").$type<DeliverableLine[]>().notNull().default([]),
    /** 方案册 PDF，在私有桶，由客服按需发送 */
    brochureFileId: fileId("brochure_file_id"),
    /** 改过的网址标识，访问时永久跳转到现在的 */
    previousSlugs: strings("previous_slugs"),
    location: varchar("location", { length: 100 }),
    year: smallint("year"),
    clientName: varchar("client_name", { length: 100 }),
    isPublished: isPublished(),
    isFeatured: boolean("is_featured").notNull().default(false),
    sortOrder: sortOrder(),
    /** 并发版本号，保存时比对 */
    version: integer("version").notNull().default(1),
    ...timestamps,
    ...softDelete,
  },
  (table) => [
    check("works_type_valid", oneOf(table.type, workTypes)),
    check("works_building_type_valid", oneOf(table.buildingType, buildingTypes)),
    // 设计作品没有真实客户，写上这些内容就是虚构业绩（handoff 9.1），编辑无法绕过
    check(
      "works_design_work_has_no_client",
      sql`${table.type} <> 'design_work' or (${table.location} is null and ${table.year} is null and ${table.clientName} is null)`,
    ),
    index("works_list_index").on(table.isPublished, table.isFeatured, table.sortOrder),
    index("works_brochure_index").on(table.brochureFileId),
  ],
);

const workId = () =>
  uuid("work_id")
    .notNull()
    .references(() => works.id);

export const workAssets = pgTable(
  "work_assets",
  {
    id: id(),
    workId: workId(),
    deliverableType: varchar("deliverable_type", { length: 30 })
      .$type<keyof typeof deliverableTypes>()
      .notNull(),
    placement: varchar("placement", { length: 20 }).$type<keyof typeof assetPlacements>(),
    fileId: fileId(),
    drawingNumber: varchar("drawing_number", { length: 30 }),
    drawingTitle: varchar("drawing_title", { length: 100 }),
    caption: varchar("caption", { length: 300 }),
    altText: varchar("alt_text", { length: 200 }).notNull(),
    sortOrder: sortOrder(),
    /** 素材来源与授权情况 */
    source: varchar("source", { length: 200 }).notNull(),
    licenseNote: varchar("license_note", { length: 300 }).notNull(),
    isAiGenerated: boolean("is_ai_generated").notNull().default(false),
    /** 审核人为空表示未审核，不能展示 */
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check("work_assets_type_valid", oneOf(table.deliverableType, deliverableTypes)),
    // 为空时结果是 null，按约束规则视为通过
    check("work_assets_placement_valid", oneOf(table.placement, assetPlacements)),
    check(
      "work_assets_placement_is_rendering",
      sql`${table.placement} is null or ${table.deliverableType} = 'rendering'`,
    ),
    uniqueIndex("work_assets_placement_unique").on(table.workId, table.placement),
    check(
      "work_assets_review_complete",
      sql`(${table.reviewedBy} is null) = (${table.reviewedAt} is null)`,
    ),
    index("work_assets_work_index").on(table.workId, table.deliverableType, table.sortOrder),
    index("work_assets_reviewer_index").on(table.reviewedBy),
    index("work_assets_file_index").on(table.fileId),
  ],
);

const score = (name: string) => smallint(name).notNull();

/** 作品评分，每次评审一行，以最新一行为准。七项含义见 config/business 的 workScoreItems。 */
export const workScores = pgTable(
  "work_scores",
  {
    id: id(),
    workId: workId(),
    rendering: score("rendering"),
    logic: score("logic"),
    drawings: score("drawings"),
    consistency: score("consistency"),
    standards: score("standards"),
    layout: score("layout"),
    legal: score("legal"),
    comment: text("comment"),
    reviewerId: uuid("reviewer_id")
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (table) => [
    check(
      "work_scores_in_range",
      sql`least(${table.rendering}, ${table.logic}, ${table.drawings}, ${table.consistency}, ${table.standards}, ${table.layout}, ${table.legal}) >= ${sql.raw(String(workScoreRange.min))} and greatest(${table.rendering}, ${table.logic}, ${table.drawings}, ${table.consistency}, ${table.standards}, ${table.layout}, ${table.legal}) <= ${sql.raw(String(workScoreRange.max))}`,
    ),
    index("work_scores_work_index").on(table.workId, table.createdAt),
    index("work_scores_reviewer_index").on(table.reviewerId),
  ],
);

/** 真实项目的展示授权，发布前必须有在有效期内的记录。 */
export const workAuthorizations = pgTable(
  "work_authorizations",
  {
    id: id(),
    workId: workId(),
    licensor: varchar("licensor", { length: 100 }).notNull(),
    scope: varchar("scope", { length: 500 }).notNull(),
    validFrom: date("valid_from").notNull(),
    /** 为空表示长期有效 */
    validUntil: date("valid_until"),
    fileId: fileId(),
    ...timestamps,
  },
  (table) => [
    check(
      "work_authorizations_period_valid",
      sql`${table.validUntil} is null or ${table.validUntil} >= ${table.validFrom}`,
    ),
    index("work_authorizations_work_index").on(table.workId),
    index("work_authorizations_file_index").on(table.fileId),
  ],
);
