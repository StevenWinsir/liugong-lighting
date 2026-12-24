import { sql, type AnyColumn, type SQL } from "drizzle-orm";
import { timestamp } from "drizzle-orm/pg-core";

const time = (name: string) => timestamp(name, { withTimezone: true });

/** 每张业务表都有的时间列（handoff 第 11 章）。时间一律取数据库时钟。 */
export const timestamps = {
  createdAt: time("created_at").notNull().defaultNow(),
  updatedAt: time("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => sql`now()`),
};

/** 软删除时间，handoff 中标 ※ 的表使用。 */
export const softDelete = { deletedAt: time("deleted_at") };

/** 取值范围约束。values 只能来自代码常量，不能是用户输入。 */
export function oneOf(column: AnyColumn, values: object | readonly string[]): SQL {
  const keys = Array.isArray(values) ? values : Object.keys(values);
  return sql`${column} in (${sql.raw(keys.map((key) => `'${key}'`).join(", "))})`;
}
