import { jsonb, pgTable, primaryKey, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

/** 站点设置（第三层配置）。键的类型与默认值见 src/config/site-settings.ts。 */
export const siteSettings = pgTable(
  "site_settings",
  {
    group: varchar("group", { length: 50 }).notNull(),
    key: varchar("key", { length: 100 }).notNull(),
    value: jsonb("value").notNull(),
    /** 修改人。用户表在 R3 建立，届时补外键。 */
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.group, table.key] })],
);
