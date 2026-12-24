import { and, eq, isNull } from "drizzle-orm";
import { users } from "@/db/schema";
import { getDb, type Database, type Transaction } from "@/server/db";

/** 正常状态的管理员，工作室站内通知默认发给他们。 */
export async function listAdminIds(db: Database | Transaction = getDb()): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "admin"), isNull(users.disabledAt)));
  return rows.map((row) => row.id);
}

/** 通知邮件的收件地址。账号停用后返回 null，不再发送。 */
export async function notificationEmailOf(
  userId: string,
  db: Database | Transaction = getDb(),
): Promise<string | null> {
  const [row] = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.disabledAt)));
  return row?.email ?? null;
}
