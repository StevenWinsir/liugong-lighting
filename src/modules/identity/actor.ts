import { and, eq, lt, sql } from "drizzle-orm";
import { loginLimits } from "@/config/limits";
import type { Role } from "@/config/routes";
import { sessions } from "@/db/schema";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import type { Actor } from "./permissions";

/**
 * 从请求的 Cookie 得到当前用户，每次都查数据库，因此停用账号、吊销会话立即生效。
 * 客户的会话在使用时顺延，员工的 12 小时不顺延。
 */
export async function getActor(headers: Headers): Promise<Actor | null> {
  const result = await getAuth().api.getSession({
    headers,
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (!result) return null;
  const { user, session } = result;
  if (user.disabledAt) return null;

  const role = user.role as Role;
  if (role === "customer") await renewCustomerSession(session.id, session.expiresAt);
  return {
    userId: user.id,
    sessionId: session.id,
    email: user.email,
    name: user.name,
    role,
    twoFactorEnabled: user.twoFactorEnabled === true,
  };
}

async function renewCustomerSession(sessionId: string, expiresAt: Date): Promise<void> {
  const { customerSessionDays, customerSessionRenewDays } = loginLimits;
  const renewBefore = Date.now() + (customerSessionDays - customerSessionRenewDays) * 86_400_000;
  if (expiresAt.getTime() > renewBefore) return;
  await getDb()
    .update(sessions)
    .set({ expiresAt: sql`now() + make_interval(days => ${customerSessionDays})` })
    // 只延长，不缩短：同时打开多个页面时重复执行也没有影响
    .where(
      and(
        eq(sessions.id, sessionId),
        lt(sessions.expiresAt, sql`now() + make_interval(days => ${customerSessionDays})`),
      ),
    );
}

/** 退出：删除服务器上的会话，返回清除 Cookie 的响应头。 */
export async function signOut(headers: Headers): Promise<string[]> {
  const { headers: responseHeaders } = await getAuth().api.signOut({ headers, returnHeaders: true });
  return responseHeaders.getSetCookie();
}
