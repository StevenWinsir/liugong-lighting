import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  deliveryChannels,
  deliveryStatuses,
  type DeliveryChannel,
  type DeliveryStatus,
  type NotificationEvent,
  type NotificationParams,
} from "@/config/notifications";
import { oneOf, timestamps } from "./columns";
import { users } from "./identity";

const time = (name: string) => timestamp(name, { withTimezone: true });

/** 站内通知。写入即送达，与业务数据在同一事务内。 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipientId: uuid("recipient_id")
      .notNull()
      .references(() => users.id),
    type: varchar("type", { length: 40 }).$type<NotificationEvent>().notNull(),
    title: varchar("title", { length: 100 }).notNull(),
    body: varchar("body", { length: 500 }).notNull(),
    /** 站内跳转路径 */
    href: varchar("href", { length: 200 }),
    readAt: time("read_at"),
    /** 同一业务事件对同一人只写一条 */
    eventKey: varchar("event_key", { length: 150 }).notNull(),
    ...timestamps,
  },
  (table) => [
    unique("notifications_event_unique").on(table.recipientId, table.eventKey),
    index("notifications_unread_index").on(table.recipientId, table.readAt, table.createdAt),
    index("notifications_list_index").on(table.recipientId, table.createdAt),
  ],
);

/** 站外投递：每个渠道、每个接收方一行，各自独立重试。 */
export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channel: varchar("channel", { length: 20 }).$type<DeliveryChannel>().notNull(),
    /** 邮箱地址；群机器人为固定的群名称 */
    recipient: varchar("recipient", { length: 254 }).notNull(),
    /** 有账号的接收人，发送时取其最新邮箱 */
    recipientId: uuid("recipient_id").references(() => users.id),
    template: varchar("template", { length: 40 }).$type<NotificationEvent>().notNull(),
    /** 模板所需的编号与摘要，不放联系方式和图纸链接 */
    params: jsonb("params").$type<NotificationParams>().notNull(),
    status: varchar("status", { length: 20 }).$type<DeliveryStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    /** 外部服务返回的编号 */
    receipt: varchar("receipt", { length: 300 }),
    errorReason: varchar("error_reason", { length: 500 }),
    idempotencyKey: varchar("idempotency_key", { length: 400 }).notNull().unique(),
    /** 同一分组在时间窗口内合并为一封，例如同一项目的留言 */
    mergeKey: varchar("merge_key", { length: 100 }),
    /** 已经并入这一封的其他事件的幂等键 */
    mergedKeys: text("merged_keys")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    sendAfter: time("send_after").notNull().defaultNow(),
    sentAt: time("sent_at"),
    ...timestamps,
  },
  (table) => [
    check("notification_deliveries_channel_valid", oneOf(table.channel, deliveryChannels)),
    check("notification_deliveries_status_valid", oneOf(table.status, deliveryStatuses)),
    check(
      "notification_deliveries_sent_complete",
      sql`(${table.status} = 'sent') = (${table.sentAt} is not null)`,
    ),
    index("notification_deliveries_status_index").on(table.status, table.createdAt),
    index("notification_deliveries_recipient_index").on(
      table.channel,
      table.recipient,
      table.createdAt,
    ),
    index("notification_deliveries_recipient_id_index").on(table.recipientId),
    index("notification_deliveries_merge_index").on(table.mergeKey, table.recipient, table.sendAfter),
  ],
);
