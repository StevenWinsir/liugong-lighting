import { and, eq, isNull, sql } from "drizzle-orm";
import { messages } from "@/config/messages";
import { customerProfiles, sessions, users } from "@/db/schema";
import type { Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { deny, scopeOf, type Actor } from "./permissions";

/** 注销后显示的名称，业务单据上用它代替客户姓名。 */
const CLOSED_NAME = "已注销的客户";

/** 锁定要注销的客户：本人或管理员。返回原来的邮箱。 */
export async function lockCustomerToClose(tx: Transaction, actor: Actor, userId: string): Promise<{ email: string }> {
  const scope = scopeOf(actor, "profile.manage");
  if (!scope) deny(actor, "profile.manage");
  const [user] = await tx
    .select({ email: users.email })
    .from(users)
    .where(
      and(
        eq(users.id, userId),
        eq(users.role, "customer"),
        isNull(users.disabledAt),
        scope === "own" ? eq(users.id, actor.userId) : undefined,
      ),
    )
    .for("update");
  if (!user) throw new AppError("not_found", messages.targetNotFound);
  return user;
}

/**
 * 去除账号和档案里的个人信息，并退出全部设备。账号这一行保留，合同、报价、项目仍能连到它。
 * 邮箱换成不能收信的地址后，原来的邮箱可以重新注册。
 */
export async function closeCustomerAccount(tx: Transaction, userId: string): Promise<void> {
  await tx
    .update(users)
    .set({
      name: CLOSED_NAME,
      // .invalid 是标准保留的后缀，永远不会有真实邮箱
      email: `deleted-${userId}@closed.invalid`,
      emailVerified: false,
      image: null,
      loginPhone: null,
      loginPhoneVerified: false,
      disabledAt: sql`now()`,
    })
    .where(eq(users.id, userId));
  await tx.delete(sessions).where(eq(sessions.userId, userId));
  await tx
    .update(customerProfiles)
    .set({
      company: null,
      contactName: null,
      contactPhone: null,
      customerType: null,
      city: null,
      internalNote: null,
      deletedAt: sql`now()`,
    })
    .where(eq(customerProfiles.userId, userId));
}
