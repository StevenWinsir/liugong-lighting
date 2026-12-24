import {
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./identity";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** 操作审计。只增不改，由数据库触发器保证。 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 操作人；命令行脚本等系统操作为空 */
    actorId: uuid("actor_id").references(() => users.id),
    action: varchar("action", { length: 60 }).notNull(),
    objectType: varchar("object_type", { length: 40 }).notNull(),
    objectId: varchar("object_id", { length: 100 }),
    /** 变更摘要，写入前已脱敏 */
    changes: jsonb("changes"),
    ip: varchar("ip", { length: 45 }),
    createdAt: createdAt(),
  },
  (table) => [
    index("audit_logs_created_index").on(table.createdAt),
    index("audit_logs_actor_index").on(table.actorId, table.createdAt),
    index("audit_logs_object_index").on(table.objectType, table.objectId, table.createdAt),
  ],
);

/** 状态变更历史，与状态变更在同一事务写入。只增不改，由数据库触发器保证。 */
export const statusHistory = pgTable(
  "status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    objectType: varchar("object_type", { length: 40 }).notNull(),
    objectId: uuid("object_id").notNull(),
    /** 新建时为空 */
    fromStatus: varchar("from_status", { length: 40 }),
    toStatus: varchar("to_status", { length: 40 }).notNull(),
    reason: varchar("reason", { length: 500 }),
    actorId: uuid("actor_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (table) => [
    index("status_history_object_index").on(table.objectType, table.objectId, table.createdAt),
    index("status_history_actor_index").on(table.actorId),
  ],
);

/** 业务编号的当日流水。 */
export const documentCounters = pgTable(
  "document_counters",
  {
    prefix: varchar("prefix", { length: 10 }).notNull(),
    day: date("day").notNull(),
    lastNumber: integer("last_number").notNull(),
  },
  (table) => [primaryKey({ columns: [table.prefix, table.day] })],
);

/** 限流计数。键只存哈希，不含邮箱和 IP 原文。 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: varchar("key", { length: 100 }).primaryKey(),
    count: integer("count").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("rate_limits_expires_index").on(table.expiresAt)],
);
