import { and, eq, isNull, ne } from "drizzle-orm";
import type { z } from "zod";
import { loginLimits } from "@/config/limits";
import { users, verifications } from "@/db/schema";
import { recordAudit, type AuditAction } from "@/modules/audit";
import { getAuth, hashVerificationIdentifier, PASSWORD_TOKEN_PREFIX } from "@/server/auth";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { clearRateLimit, reserveAttempt } from "@/server/rate-limit";
import { translateAuthError } from "./auth-error";
import { needsTwoFactorSetup, type Actor } from "./permissions";
import type { setPasswordSchema, staffLoginSchema } from "./rules";

const WRONG_CREDENTIALS = "邮箱或密码不正确。";
const LINK_INVALID = "链接已失效或已使用过，请联系管理员重新发送。";
const CODE_ERRORS = {
  INVALID_CODE: "验证码不正确。请确认手机时间准确，并输入当前显示的 6 位数字。",
  INVALID_BACKUP_CODE: "备用码不正确，或已经使用过。",
  INVALID_TWO_FACTOR_COOKIE: "停留时间过长，请重新输入邮箱和密码。",
  FAILED_TO_CREATE_SESSION: "停留时间过长，请重新输入邮箱和密码。",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "输错次数过多，请重新输入邮箱和密码。",
  ACCOUNT_TEMPORARILY_LOCKED: `连续输错次数过多，账号已锁定 ${loginLimits.staffLockMinutes} 分钟，请稍后再试。`,
};

const passwordKey = (email: string) => `staff-login:${email}`;

/** 连续输错密码达到上限就锁定。不存在的邮箱同样计数，避免借此探测账号。 */
async function withPasswordLock<T>(email: string, check: () => Promise<T>): Promise<T> {
  await reserveAttempt({
    key: passwordKey(email),
    max: loginLimits.staffMaxFailures,
    windowSeconds: loginLimits.staffLockMinutes * 60,
    message: (seconds) =>
      `连续输错次数过多，已暂时锁定，请 ${Math.max(1, Math.ceil(seconds / 60))} 分钟后再试。`,
  });
  const result = await check();
  await clearRateLimit(passwordKey(email));
  return result;
}

const audit = (userId: string, action: AuditAction, ip: string) =>
  getDb().transaction((tx) =>
    recordAudit(tx, { actorId: userId, action, objectType: "user", objectId: userId, ip }),
  );

export type StaffLoginResult = {
  setCookies: string[];
  /** two_factor：还要输入动态验证码；setup：管理员须先开启两步验证；done：登录完成 */
  step: "two_factor" | "setup" | "done";
};

export async function signInStaff(
  { email, password }: z.output<typeof staffLoginSchema>,
  headers: Headers,
  ip: string,
): Promise<StaffLoginResult> {
  const { headers: responseHeaders, response } = await withPasswordLock(email, () =>
    // 停用的账号在建立会话时被拒绝，提示与密码错误相同
    translateAuthError(
      () => getAuth().api.signInEmail({ body: { email, password }, headers, returnHeaders: true }),
      { INVALID_EMAIL_OR_PASSWORD: WRONG_CREDENTIALS, FAILED_TO_CREATE_SESSION: WRONG_CREDENTIALS },
    ),
  );
  const setCookies = responseHeaders.getSetCookie();
  if ("twoFactorRedirect" in response) return { setCookies, step: "two_factor" };

  const { user } = response;
  await audit(user.id, "staff.signed_in", ip);
  const [member] = await getDb()
    .select({ role: users.role, twoFactorEnabled: users.twoFactorEnabled })
    .from(users)
    .where(eq(users.id, user.id));
  return { setCookies, step: member && needsTwoFactorSetup(member) ? "setup" : "done" };
}

/** 登录的第二步：动态验证码，或手机丢失时用备用码。 */
export async function verifySecondFactor(
  { method, code }: { method: "totp" | "backup_code"; code: string },
  headers: Headers,
  ip: string,
): Promise<string[]> {
  const { api } = getAuth();
  const input = { body: { code }, headers, returnHeaders: true as const };
  const { headers: responseHeaders, response } = await translateAuthError(
    async () =>
      method === "totp" ? await api.verifyTOTP(input) : await api.verifyBackupCode(input),
    CODE_ERRORS,
  );
  await audit(response.user.id, "staff.signed_in", ip);
  return responseHeaders.getSetCookie();
}

/** 开始开启两步验证：再次核对密码，返回二维码内容和备用码。此时尚未生效。 */
export async function startTwoFactorSetup(
  actor: Actor,
  password: string,
  headers: Headers,
): Promise<{ totpUri: string; backupCodes: string[] }> {
  assertCanSetUpTwoFactor(actor);
  const result = await withPasswordLock(actor.email, () =>
    translateAuthError(
      () => getAuth().api.enableTwoFactor({ body: { password, method: "totp" }, headers }),
      { INVALID_PASSWORD: "密码不正确。" },
    ),
  );
  if (result.method !== "totp") throw new Error("两步验证方式与预期不符");
  return { totpUri: result.totpURI, backupCodes: result.backupCodes };
}

/** 输入一次动态验证码，确认手机已添加成功，两步验证从此生效。 */
export async function confirmTwoFactorSetup(
  actor: Actor,
  code: string,
  headers: Headers,
  ip: string,
): Promise<string[]> {
  assertCanSetUpTwoFactor(actor);
  const { headers: responseHeaders } = await translateAuthError(
    () => getAuth().api.verifyTOTP({ body: { code }, headers, returnHeaders: true }),
    { ...CODE_ERRORS, TOTP_NOT_ENABLED: "请先输入密码并扫描二维码。" },
  );
  await audit(actor.userId, "staff.two_factor_enabled", ip);
  return responseHeaders.getSetCookie();
}

function assertCanSetUpTwoFactor(actor: Actor): void {
  if (actor.role === "customer" || actor.twoFactorEnabled) {
    throw new AppError("conflict", "两步验证已经开启。");
  }
}

/** 用邮件里的链接设置密码。成功后该成员其他地方的登录全部退出，锁定同时解除。 */
export async function setStaffPassword(
  { token, password }: z.output<typeof setPasswordSchema>,
  ip: string,
): Promise<void> {
  const [link] = await getDb()
    .select({ userId: verifications.value })
    .from(verifications)
    .where(
      eq(verifications.identifier, hashVerificationIdentifier(PASSWORD_TOKEN_PREFIX + token)),
    );
  const [member] = link
    ? await getDb()
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(
          and(eq(users.id, link.userId), ne(users.role, "customer"), isNull(users.disabledAt)),
        )
    : [];
  if (!member) throw new AppError("invalid_input", LINK_INVALID);

  await translateAuthError(
    () => getAuth().api.resetPassword({ body: { token, newPassword: password } }),
    { INVALID_TOKEN: LINK_INVALID },
  );
  await clearRateLimit(passwordKey(member.email));
  await audit(member.id, "staff.password_set", ip);
}

