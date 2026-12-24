import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { uploadScenes, type UploadScene } from "@/config/upload";
import { fileWorkflow, type FileStatus } from "@/config/workflow";
import { oneOf, softDelete, timestamps } from "./columns";
import { users } from "./identity";

const time = (name: string) => timestamp(name, { withTimezone: true });

const buckets = ["public", "private"] as const;
/** 所在桶的用途，不是桶的真实名称；真实名称在环境变量里，各环境不同。 */
export type FileBucket = (typeof buckets)[number];

/** 文件。对象路径里没有原始文件名和客户信息，原始文件名只存在这里（handoff 14.1）。 */
export const files = pgTable(
  "files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bucket: varchar("bucket", { length: 10 }).$type<FileBucket>().notNull(),
    objectKey: varchar("object_key", { length: 200 }).notNull().unique(),
    originalName: varchar("original_name", { length: 255 }).notNull(),
    extension: varchar("extension", { length: 10 }).notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    /** COS 计算的 CRC64，校验通过后写入 */
    checksum: varchar("checksum", { length: 20 }),
    /** 用途，对应 config/upload 的场景 */
    scene: varchar("scene", { length: 30 }).$type<UploadScene>().notNull(),
    status: varchar("status", { length: 20 }).$type<FileStatus>().notNull().default("pending"),
    /** 上传人；系统生成的文件为空 */
    uploadedBy: uuid("uploaded_by").references(() => users.id),
    /** 归属对象。表单还没提交时为 draft 加表单编号，提交后由业务模块改为真正的对象 */
    ownerType: varchar("owner_type", { length: 40 }).notNull(),
    ownerId: uuid("owner_id").notNull(),
    /** 浏览器给出的文件修改时间，只用来认出“刷新后重选的是同一个文件” */
    clientModifiedAt: time("client_modified_at"),
    /** 被拒绝的原因，可以直接给用户看 */
    rejectReason: varchar("reject_reason", { length: 200 }),
    /** 仅图片：按拍摄方向转正后的宽高，以及内嵌的低清占位图 */
    width: integer("width"),
    height: integer("height"),
    placeholder: text("placeholder"),
    ...timestamps,
    ...softDelete,
  },
  (table) => [
    check("files_bucket_valid", oneOf(table.bucket, buckets)),
    check("files_scene_valid", oneOf(table.scene, uploadScenes)),
    check("files_status_valid", oneOf(table.status, fileWorkflow)),
    check("files_size_positive", sql`${table.size} > 0`),
    check("files_reject_reason", sql`${table.status} <> 'rejected' or ${table.rejectReason} is not null`),
    index("files_owner_index").on(table.ownerType, table.ownerId, table.scene),
    index("files_uploader_index").on(table.uploadedBy, table.status),
    index("files_status_index").on(table.status, table.createdAt),
    index("files_created_index").on(table.createdAt),
    index("files_deleted_index")
      .on(table.deletedAt)
      .where(sql`${table.deletedAt} is not null`),
  ],
);

/** 由原文件生成的图片。官网素材的放在公开桶，其余放在私有桶。 */
export const fileDerivatives = pgTable(
  "file_derivatives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id, { onDelete: "cascade" }),
    /** 规格，例如 960.webp；original 为公开素材的原样副本 */
    variant: varchar("variant", { length: 20 }).notNull(),
    bucket: varchar("bucket", { length: 10 }).$type<FileBucket>().notNull(),
    objectKey: varchar("object_key", { length: 200 }).notNull().unique(),
    /** 视频、PDF 的副本没有宽高 */
    width: integer("width"),
    height: integer("height"),
    size: bigint("size", { mode: "number" }).notNull(),
    ...timestamps,
  },
  (table) => [
    unique("file_derivatives_variant_unique").on(table.fileId, table.variant),
    check("file_derivatives_bucket_valid", oneOf(table.bucket, buckets)),
  ],
);

/** 下载和预览记录。文件彻底删除后记录仍保留，因此另存一份文件名。 */
export const downloadLogs = pgTable(
  "download_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    userId: uuid("user_id").references(() => users.id),
    ip: varchar("ip", { length: 45 }).notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("download_logs_file_index").on(table.fileId, table.createdAt),
    index("download_logs_user_index").on(table.userId, table.createdAt),
  ],
);
