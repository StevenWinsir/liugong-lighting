import { eq } from "drizzle-orm";
import type { z } from "zod";
import { loginLimits } from "@/config/limits";
import { customerProfiles, users } from "@/db/schema";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { mailTemplates, sendMail, type MailContent } from "@/server/mail";
import { translateAuthError } from "./auth-error";
import { allowImmediateResend, limitCodeRequests } from "./code-limits";
import type { loginCodeSchema } from "./rules";

export const CODE_ERRORS = {
  INVALID_OTP: `验证码不正确，请核对后重新输入。连续输错 ${loginLimits.codeMaxAttempts} 次后须重新获取。`,
  OTP_EXPIRED: "验证码已过期，请重新获取。",
  TOO_MANY_ATTEMPTS: "验证码输错次数过多，已失效，请重新获取。",
};

/** 只有正常状态的客户，以及还没有账号的邮箱，可以从客户入口登录。 */
async function canUseCustomerLogin(email: string): Promise<boolean> {
  const [user] = await getDb()
    .select({ role: users.role, disabledAt: users.disabledAt })
    .from(users)
    .where(eq(users.email, email));
  return !user || (user.role === "customer" && !user.disabledAt);
}

/** 发送失败时允许立刻重试，再把错误交给页面提示。 */
export async function sendCodeMail(email: string, content: MailContent): Promise<void> {
  try {
    await sendMail(email, content);
  } catch (error) {
    await allowImmediateResend(email);
    throw error;
  }
}

/** 获取登录验证码。无论邮箱是否注册、是否属于员工，页面得到的结果完全一致。 */
export async function requestLoginCode(email: string, ip: string): Promise<void> {
  await limitCodeRequests(email, ip);
  if (!(await canUseCustomerLogin(email))) {
    return sendCodeMail(email, mailTemplates.loginUnavailable());
  }
  const code = await getAuth().api.createVerificationOTP({ body: { email, type: "sign-in" } });
  await sendCodeMail(email, mailTemplates.loginCode(code));
}

/** 用验证码登录，首次使用自动注册并建立客户档案。返回要写入浏览器的 Cookie。 */
export async function signInWithCode(
  { email, code }: z.output<typeof loginCodeSchema>,
  headers: Headers,
): Promise<string[]> {
  // 员工本来就收不到验证码，这里再查一次，保证两个入口按角色严格分开
  if (!(await canUseCustomerLogin(email))) {
    throw new AppError("invalid_input", CODE_ERRORS.INVALID_OTP);
  }
  const { headers: responseHeaders, response } = await translateAuthError(
    () =>
      getAuth().api.signInEmailOTP({
        body: { email, otp: code },
        headers,
        returnHeaders: true,
      }),
    CODE_ERRORS,
  );
  await getDb()
    .insert(customerProfiles)
    .values({ userId: response.user.id })
    .onConflictDoNothing({ target: customerProfiles.userId });
  return responseHeaders.getSetCookie();
}
