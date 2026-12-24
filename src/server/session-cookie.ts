import { loginLimits } from "@/config/limits";

export const AUTH_COOKIE_PREFIX = "liugong";
const SESSION_COOKIE = `${AUTH_COOKIE_PREFIX}.session_token`;

type CookieReader = { get: (name: string) => { value: string } | undefined };

/**
 * 只看有没有登录 Cookie，不查数据库，供 Proxy 使用。有 Cookie 不代表已登录，
 * 真正的检查在页面和业务函数里。网站是 https 时名称带 __Secure- 前缀。
 */
export function readSessionCookie(cookies: CookieReader) {
  for (const name of [`__Secure-${SESSION_COOKIE}`, SESSION_COOKIE]) {
    const value = cookies.get(name)?.value;
    if (value) return { name, value };
  }
  return undefined;
}

/** 客户使用期间顺延浏览器端 Cookie 的有效期，与服务器上的会话顺延对应。 */
export const renewedSessionCookie = ({ name, value }: { name: string; value: string }) => ({
  name,
  value,
  httpOnly: true,
  sameSite: "lax" as const,
  secure: name.startsWith("__Secure-"),
  path: "/",
  maxAge: loginLimits.customerSessionDays * 86_400,
});
