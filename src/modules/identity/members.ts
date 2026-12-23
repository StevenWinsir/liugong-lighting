import { randomBytes } from "node:crypto";
import { and, asc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { getEnv } from "@/config/env";
import { loginLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import { routes, type Role } from "@/config/routes";
import { accounts, sessions, twoFactors, users, verifications } from "@/db/schema";
import { recordAudit, type AuditAction } from "@/modules/audit";
import { hashVerificationIdentifier, PASSWORD_TOKEN_PREFIX } from "@/server/auth";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { mailTemplates, sendMail } from "@/server/mail";
import { authorize, type Actor } from "./permissions";
import type { MemberInput } from "./rules";

export type Member = {
  id: string;
  name: string;
  email: string;
  role: Role;
  disabled: boolean;
  passwordSet: boolean;
  twoFactorEnabled: boolean;
};

/** 成员只有几个人，按 handoff 4.4 仍设上限。 */
const LIST_LIMIT = 100;

export async function listMembers(actor: Actor): Promise<Member[]> {
  authorize(actor, "member.manage");
  return getDb()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      disabled: sql<boolean>`${users.disabledAt} is not null`,
      passwordSet: sql<boolean>`${accounts.password} is not null`,
      twoFactorEnabled: users.twoFactorEnabled,
    })
    .from(users)
    .leftJoin(accounts, and(eq(accounts.userId, users.id), eq(accounts.providerId, "credential")))
    .where(ne(users.role, "customer"))
    .orderBy(sql`${users.disabledAt} is not null`, asc(users.createdAt))
    .limit(LIST_LIMIT);
}

/**
 * 生成设置密码的链接，之前的链接同时作废。数据库只存哈希。
 * 令牌放在 # 后面，浏览器不会把它发给服务器，因此不会出现在访问日志里。
 */
async function createPasswordLink(tx: Transaction, userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await tx.delete(verifications).where(eq(verifications.value, userId));
  await tx.insert(verifications).values({
    identifier: hashVerificationIdentifier(PASSWORD_TOKEN_PREFIX + token),
    value: userId,
    expiresAt: sql`now() + make_interval(hours => ${loginLimits.staffInviteHours})`,
  });
  return `${new URL(routes.staffPassword, getEnv().APP_BASE_URL)}#token=${token}`;
}

/** 新增或重发后的结果。账号已经保存，邮件失败时管理员可以点“重发链接”。 */
export type InviteResult = { mailSent: boolean };

async function sendPasswordLink(name: string, email: string, url: string): Promise<InviteResult> {
  try {
    await sendMail(email, mailTemplates.staffPassword(name, url));
    return { mailSent: true };
  } catch (error) {
    if (error instanceof AppError) return { mailSent: false };
    throw error;
  }
}

async function insertMember(tx: Transaction, input: MemberInput): Promise<string> {
  const [created] = await tx
    .insert(users)
    .values(input)
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  if (!created) {
    throw new AppError("conflict", "这个邮箱已有账号，不能重复添加。员工邮箱不能与客户账号共用。");
  }
  return created.id;
}

export async function createMember(
  actor: Actor,
  input: MemberInput,
  ip: string,
): Promise<InviteResult> {
  authorize(actor, "member.manage");
  const url = await getDb().transaction(async (tx) => {
    const id = await insertMember(tx, input);
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "member.created",
      objectType: "user",
      objectId: id,
      changes: input,
      ip,
    });
    return createPasswordLink(tx, id);
  });
  return sendPasswordLink(input.name, input.email, url);
}

/** 对一名已有成员执行操作：查到并锁定该行，和审计写在同一事务。 */
async function changeMember<T>(
  actor: Actor,
  { memberId, disabled, action, ip }: {
    memberId: string;
    /** 操作前该成员应处于的状态 */
    disabled: boolean;
    action: AuditAction;
    ip: string;
  },
  change: (tx: Transaction, member: { name: string; email: string }) => Promise<T>,
): Promise<T> {
  authorize(actor, "member.manage");
  return getDb().transaction(async (tx) => {
    const [member] = await tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(
        and(
          eq(users.id, memberId),
          ne(users.role, "customer"),
          disabled ? isNotNull(users.disabledAt) : isNull(users.disabledAt),
        ),
      )
      .for("update");
    if (!member) throw new AppError("not_found", messages.targetNotFound);
    const result = await change(tx, member);
    await recordAudit(tx, {
      actorId: actor.userId,
      action,
      objectType: "user",
      objectId: memberId,
      ip,
    });
    return result;
  });
}

/** 停用成员：同时吊销全部会话和未使用的链接，对方下一次操作就会退出。 */
export async function disableMember(actor: Actor, memberId: string, ip: string): Promise<void> {
  authorize(actor, "member.manage");
  if (memberId === actor.userId) throw new AppError("conflict", "不能停用自己的账号。");
  await changeMember(
    actor,
    { memberId, disabled: false, action: "member.disabled", ip },
    async (tx) => {
      await tx.update(users).set({ disabledAt: sql`now()` }).where(eq(users.id, memberId));
      await tx.delete(sessions).where(eq(sessions.userId, memberId));
      await tx.delete(verifications).where(eq(verifications.value, memberId));
    },
  );
}

export async function restoreMember(actor: Actor, memberId: string, ip: string): Promise<void> {
  await changeMember(
    actor,
    { memberId, disabled: true, action: "member.restored", ip },
    async (tx) => {
      await tx.update(users).set({ disabledAt: null }).where(eq(users.id, memberId));
    },
  );
}

/** 重发设置密码的链接，成员忘记密码时也用它。原密码在设置新密码后失效。 */
export async function resendPasswordLink(
  actor: Actor,
  memberId: string,
  ip: string,
): Promise<InviteResult> {
  const { name, email, url } = await changeMember(
    actor,
    { memberId, disabled: false, action: "member.password_link_sent", ip },
    async (tx, member) => ({ ...member, url: await createPasswordLink(tx, memberId) }),
  );
  return sendPasswordLink(name, email, url);
}

async function clearTwoFactor(tx: Transaction, userId: string): Promise<void> {
  await tx.delete(twoFactors).where(eq(twoFactors.userId, userId));
  await tx.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, userId));
  await tx.delete(sessions).where(eq(sessions.userId, userId));
}

/** 成员手机丢失且没有备用码时使用。对方会退出登录，管理员角色须重新开启才能进后台。 */
export async function resetMemberTwoFactor(
  actor: Actor,
  memberId: string,
  ip: string,
): Promise<void> {
  authorize(actor, "member.manage");
  if (memberId === actor.userId) {
    throw new AppError("conflict", "不能重置自己的两步验证，请让其他管理员操作。");
  }
  await changeMember(
    actor,
    { memberId, disabled: false, action: "member.two_factor_reset", ip },
    (tx) => clearTwoFactor(tx, memberId),
  );
}

/**
 * 供服务器上的命令行脚本使用：创建管理员，或给已有管理员重新生成设置密码的链接。
 * 网页没有任何入口可以调用它。返回的链接只显示给执行脚本的人。
 */
export async function provisionAdmin(
  { name, email }: Pick<MemberInput, "name" | "email">,
  { resetTwoFactor = false }: { resetTwoFactor?: boolean } = {},
): Promise<{ created: boolean; url: string }> {
  return getDb().transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: users.id, role: users.role, disabledAt: users.disabledAt })
      .from(users)
      .where(eq(users.email, email))
      .for("update");
    if (existing && (existing.role !== "admin" || existing.disabledAt)) {
      throw new AppError("conflict", "这个邮箱已有账号，但不是正常状态的管理员，请换一个邮箱。");
    }
    const id = existing?.id ?? (await insertMember(tx, { name, email, role: "admin" }));
    const record = (action: AuditAction) =>
      recordAudit(tx, {
        actorId: null,
        action,
        objectType: "user",
        objectId: id,
        changes: { via: "命令行脚本" },
      });
    if (existing && resetTwoFactor) {
      await clearTwoFactor(tx, id);
      await record("member.two_factor_reset");
    }
    await record(existing ? "member.password_link_sent" : "member.created");
    return { created: !existing, url: await createPasswordLink(tx, id) };
  });
}
