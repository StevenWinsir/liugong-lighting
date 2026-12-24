import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/config/content-security";
import { getEnv, isDevServer } from "@/config/env";
import { messages } from "@/config/messages";
import { loginHref, routeRoles, routes, workHref } from "@/config/routes";
import { lookUpWork, serviceExists, type PageLookup } from "@/modules/content";
import { getClientIp } from "@/server/client-ip";
import { getLogger } from "@/server/logger";
import { CURRENT_PATH_HEADER, REQUEST_ID_HEADER, resolveRequestId } from "@/server/request-id";
import { readSessionCookie, renewedSessionCookie } from "@/server/session-cookie";

let securityPolicy: string | undefined;

/**
 * 给每个请求分配编号并记录一行日志，加上内容安全策略；没有登录的人访问门户或后台时跳到登录页；
 * 作品和服务的网址不存在时返回 404，作品改过网址的跳到新网址。
 * 登录检查这里只看有没有登录 Cookie，是三道检查里的第一道，不能代替页面和业务函数里的检查（handoff 12.3）。
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  const { pathname, search } = request.nextUrl;

  getLogger().info(
    { requestId, ip: getClientIp(request.headers), method: request.method, path: pathname + search },
    "收到请求",
  );

  const response = await respond(request, requestId);
  response.headers.set(REQUEST_ID_HEADER, requestId);
  securityPolicy ??= contentSecurityPolicy(getEnv(), { devServer: isDevServer() });
  response.headers.set("Content-Security-Policy", securityPolicy);
  return response;
}

async function respond(request: NextRequest, requestId: string): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;

  // 组件展示页只供开发和验收使用，生产环境一律按不存在处理（R2-07）
  if (isUnder(pathname, routes.designSystem) && getEnv().APP_ENV === "production") {
    return new NextResponse(messages.notFoundTitle, {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const session = readSessionCookie(request.cookies);
  const area = routeRoles.find(({ prefix }) => isUnder(pathname, prefix));
  if (area && !session) {
    return NextResponse.redirect(new URL(loginHref(area.login, pathname + search), request.url));
  }

  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId);
  headers.set(CURRENT_PATH_HEADER, pathname + search);

  const lookup = await lookUpPage(pathname, requestId);
  if (lookup === "missing") {
    return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url), { request: { headers } });
  }
  if (typeof lookup === "object") {
    return NextResponse.redirect(new URL(workHref(lookup.movedTo) + search, request.url), 308);
  }

  const response = NextResponse.next({ request: { headers } });
  // 只在打开页面时续期：退出登录是 POST，不能在同一个响应里又把 Cookie 写回去
  if (session && request.method === "GET" && area?.prefix === routes.portal) {
    response.cookies.set(renewedSessionCookie(session));
  }
  return response;
}

/** 没有任何页面使用的地址，改写到这里会显示 404 页并返回正确的状态码。 */
const NOT_FOUND_PATH = "/_not-found-page";

/**
 * 页面开始输出后就不能再改状态码，所以作品和服务是否存在要在这里先查。
 * 授权到期的作品也由此立即打不开，不必等缓存刷新（R5-T4）。
 */
async function lookUpPage(pathname: string, requestId: string): Promise<PageLookup> {
  const [, section, slug, ...rest] = pathname.split("/");
  if (!slug || rest.length > 0) return "found";
  try {
    if (`/${section}` === routes.works) return await lookUpWork(slug);
    if (`/${section}` === routes.services) return (await serviceExists(slug)) ? "found" : "missing";
  } catch (error) {
    // 数据库暂时不可用时照常打开缓存里的页面
    getLogger().error({ err: error, requestId, path: pathname }, "核对网址失败");
  }
  return "found";
}

const isUnder = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

export const config = {
  // 静态资源和每几秒一次的健康检查不记录
  matcher: ["/((?!_next/|api/health/|.*\\.[a-z0-9]+$).*)"],
};
