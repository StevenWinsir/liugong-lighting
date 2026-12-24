import { and, eq, isNull, ne, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { customerProfiles, sessions, users } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import { mailTemplates, sendMail } from "@/server/mail";
import { messages } from "@/config/messages";
import { translateAuthError } from "./auth-error";
import { limitCodeRequests } from "./code-limits";
import { CODE_ERRORS, sendCodeMail } from "./customer-login";
import { deny, scopeOf, type Actor } from "./permissions";
import type { emailChangeSchema, ProfileInput } from "./rules";

/** 归属条件直接进入数据库查询：客户即使传入别人的编号，也查不到、改不了。 */
function visibleProfile(actor: Actor, userId: string): SQL | undefined {
  const scope = scopeOf(actor, "profile.manage");
  if (!scope) deny(actor, "profile.manage");
  return and(
    eq(customerProfiles.userId, userId),
    isNull(customerProfiles.deletedAt),
    scope === "own" ? eq(customerProfiles.userId, actor.userId) : undefined,
  );
}

const notFound = () => new AppError("not_found", messages.targetNotFound);

/** 客户档案。只取页面需要的字段，内部备注不在其中（handoff 11.1）。 */
export async function getCustomerProfile(actor: Actor, userId: string) {
  const [profile] = await getDb()
    .select({
      contactName: customerProfiles.contactName,
      company: customerProfiles.company,
      contactPhone: customerProfiles.contactPhone,
      customerType: customerProfiles.customerType,
      city: customerProfiles.city,
    })
    .from(customerProfiles)
    .where(visibleProfile(actor, userId));
  if (!profile) throw notFound();
  return profile;
}

/**
 * 审计日志不能修改，注销后也清不掉，因此只记填了哪些项，不记姓名、公司等内容。
 * 手机号由审计模块遮盖成 138****8000，认不出是谁，保留下来便于核对。
 */
export const auditableProfile = (profile: { contactPhone: string | null } & Record<string, string | null>) => ({
  filled: Object.entries(profile).flatMap(([key, value]) => (value ? [key] : [])),
  contactPhone: profile.contactPhone,
});

export async function updateCustomerProfile(
  actor: Actor,
  userId: string,
  input: ProfileInput,
  ip: string,
): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [updated] = await tx
      .update(customerProfiles)
      .set(input)
      .where(visibleProfile(actor, userId))
      .returning({ id: customerProfiles.id });
    if (!updated) throw notFound();
    await tx
      .update(users)
      .set({ name: input.contactName ?? "" })
      .where(eq(users.id, userId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "customer.profile_updated",
      objectType: "customer_profile",
      objectId: updated.id,
      changes: auditableProfile(input),
      ip,
    });
  });
}

function assertCustomer(actor: Actor): void {
  if (actor.role !== "customer") deny(actor, "profile.manage");
}

/** 更换邮箱第一步：向新邮箱发送验证码。新邮箱已被使用时提示相同，只在邮件里说明。 */
export async function requestEmailChange(actor: Actor, email: string, ip: string): Promise<void> {
  assertCustomer(actor);
  if (email === actor.email) throw new AppError("invalid_input", "新邮箱与当前邮箱相同。");
  await limitCodeRequests(email, ip);
  const [taken] = await getDb()
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));
  if (taken) return sendCodeMail(email, mailTemplates.emailChangeUnavailable());

  const code = await getAuth().api.createVerificationOTP({
    // 验证码绑定到当前用户，别人拿到也用不了
    body: { email: `${actor.userId}:${email}`, type: "change-email" },
  });
  await sendCodeMail(email, mailTemplates.emailChangeCode(code));
}

/** 更换邮箱第二步：核对验证码，更换后退出其他设备，并通知旧邮箱。 */
export async function confirmEmailChange(
  actor: Actor,
  { email, code }: z.output<typeof emailChangeSchema>,
  headers: Headers,
  ip: string,
): Promise<string[]> {
  assertCustomer(actor);
  const { headers: responseHeaders } = await translateAuthError(
    () =>
      getAuth().api.changeEmailEmailOTP({
        body: { newEmail: email, otp: code },
        headers,
        returnHeaders: true,
      }),
    { ...CODE_ERRORS, EMAIL_ALREADY_IN_USE: "这个邮箱已有账号，请换一个邮箱。" },
  );
  await getDb().transaction(async (tx) => {
    await tx
      .delete(sessions)
      .where(and(eq(sessions.userId, actor.userId), ne(sessions.id, actor.sessionId)));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "customer.email_changed",
      objectType: "user",
      objectId: actor.userId,
      changes: { from: actor.email, to: email },
      ip,
    });
  });
  try {
    await sendMail(actor.email, mailTemplates.emailChanged());
  } catch {
    // 邮箱已经更换成功，通知发不出去不能让用户以为失败；发送失败的原因已由邮件层记录
    getLogger().error(
      { alert: "email_change_notice_failed", userId: actor.userId },
      "更换邮箱的通知没有发出，请人工联系客户确认",
    );
  }
  return responseHeaders.getSetCookie();
}
