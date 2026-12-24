import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import type { Ability } from "@/config/permissions";
import { loginHref, routes } from "@/config/routes";
import { authorize, getActor, needsTwoFactorSetup, type Actor } from "@/modules/identity";
import { AppError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import { CURRENT_PATH_HEADER } from "@/server/request-id";

/** 当前用户。同一次请求内只查一次数据库，不跨请求缓存。 */
export const getCurrentActor = cache(async () => getActor(await headers()));

/** 登录失效时跳到登录页，登录后回到当前页面。 */
async function redirectToLogin(login: string, fallback: string): Promise<never> {
  redirect(loginHref(login, (await headers()).get(CURRENT_PATH_HEADER) ?? fallback));
}

/** 客户门户的页面和操作使用。员工没有门户，回到后台。 */
export async function requireCustomer(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) return redirectToLogin(routes.login, routes.portal);
  if (actor.role !== "customer") redirect(routes.admin);
  return actor;
}

/**
 * 后台的页面和操作使用。管理员未开启两步验证时，只能去开启。
 * 页面传入 ability 时同时检查权限；操作不用传，由业务函数检查并给出提示。
 */
export async function requireStaff(ability?: Ability): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) return redirectToLogin(routes.staffLogin, routes.admin);
  if (actor.role === "customer") {
    getLogger().warn({ alert: "access_denied", userId: actor.userId }, "客户访问后台被拒绝");
    notFound();
  }
  if (needsTwoFactorSetup(actor)) redirect(routes.staffTwoFactor);
  if (ability) assertPageAccess(actor, ability);
  return actor;
}

/** 无权限的页面显示“没有找到”，与不存在的页面一样，并记入日志。 */
function assertPageAccess(actor: Actor, ability: Ability): void {
  try {
    // 列表页只判断能不能进入，具体能看到哪些数据由查询条件决定
    authorize(actor, ability, { own: true, assigned: true });
  } catch (error) {
    if (error instanceof AppError) notFound();
    throw error;
  }
}
