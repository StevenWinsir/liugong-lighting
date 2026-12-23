import { loginLimits } from "@/config/limits";
import { clearRateLimit, enforceRateLimits, type RateLimitRule } from "@/server/rate-limit";

const DAY = 86_400;
const HOUR = 3_600;

const resendKey = (email: string) => `email-code:resend:${email}`;

const minutes = (seconds: number) => Math.max(1, Math.ceil(seconds / 60));
const duration = (seconds: number) =>
  seconds >= 2 * HOUR ? `${Math.ceil(seconds / HOUR)} 小时` : `${minutes(seconds)} 分钟`;

/** 发送验证码前的三条限制，登录和更换邮箱共用（handoff 13.1）。 */
export async function limitCodeRequests(email: string, ip: string): Promise<void> {
  const rules: RateLimitRule[] = [
    {
      key: resendKey(email),
      max: 1,
      windowSeconds: loginLimits.codeResendSeconds,
      message: (seconds) => `验证码刚刚发送过，请 ${Math.max(1, seconds)} 秒后再获取。`,
    },
    {
      key: `email-code:day:${email}`,
      max: loginLimits.codesPerEmailPerDay,
      windowSeconds: DAY,
      message: (seconds) =>
        `这个邮箱今天获取验证码的次数已达上限，请 ${duration(seconds)}后再试，或直接打电话给我们。`,
    },
    {
      key: `email-code:ip:${ip}`,
      max: loginLimits.codesPerIpPerHour,
      windowSeconds: HOUR,
      message: (seconds) => `当前网络获取验证码过于频繁，请 ${minutes(seconds)} 分钟后再试。`,
    },
  ];
  await enforceRateLimits(rules);
}

/** 邮件没发出去时，不让用户再等 60 秒；每日和每小时的次数不退。 */
export const allowImmediateResend = (email: string) => clearRateLimit(resendKey(email));
