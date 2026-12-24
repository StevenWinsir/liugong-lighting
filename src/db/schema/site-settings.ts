import { index, jsonb, pgTable, primaryKey, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { files } from "./files";
import { users } from "./identity";

/** 站点设置（第三层配置）。键的类型与默认值见 src/config/site-settings.ts。 */
export const siteSettings = pgTable(
  "site_settings",
  {
    group: varchar("group", { length: 50 }).notNull(),
    key: varchar("key", { length: 100 }).notNull(),
    value: jsonb("value").notNull(),
    /** 值是图片时对应的文件，防止被当作无引用的文件清理 */
    fileId: uuid("file_id").references(() => files.id),
    /** 修改人，系统写入的默认值为空 */
    updatedBy: uuid("updated_by").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.group, table.key] }),
    index("site_settings_file_index").on(table.fileId),
  ],
);
