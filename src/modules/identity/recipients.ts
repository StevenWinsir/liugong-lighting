import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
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

/** 正常状态的工作室成员。 */
const activeStaff = and(ne(users.role, "customer"), isNull(users.disabledAt));

export type StaffOption = { id: string; name: string };

/** 可以指定为负责人的成员，供下拉选择。 */
export async function listStaff(db: Database | Transaction = getDb()): Promise<StaffOption[]> {
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(activeStaff)
    .orderBy(asc(users.createdAt))
    .limit(100);
  return rows.map(({ id, name, email }) => ({ id, name: name || email }));
}

export async function isActiveStaff(tx: Transaction, userId: string): Promise<boolean> {
  const rows = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, userId), activeStaff));
  return rows.length > 0;
}

/** 按邮箱找正常状态的成员，不是成员的邮箱会被忽略。 */
export async function listStaffIdsByEmail(tx: Transaction, emails: readonly string[]): Promise<string[]> {
  if (emails.length === 0) return [];
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.email, emails.map((email) => email.toLowerCase())), activeStaff));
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
