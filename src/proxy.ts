import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/config/env";
import { messages } from "@/config/messages";
import { loginHref, routeRoles, routes } from "@/config/routes";
import { getClientIp } from "@/server/client-ip";
import { getLogger } from "@/server/logger";
import { CURRENT_PATH_HEADER, REQUEST_ID_HEADER, resolveRequestId } from "@/server/request-id";
import { readSessionCookie, renewedSessionCookie } from "@/server/session-cookie";

/**
 * 给每个请求分配编号并记录一行日志；没有登录的人访问门户或后台时跳到登录页。
 * 这里只看有没有登录 Cookie，是三道检查里的第一道，不能代替页面和业务函数里的检查（handoff 12.3）。
 */
export function proxy(request: NextRequest): NextResponse {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  const { pathname, search } = request.nextUrl;

  getLogger().info(
    { requestId, ip: getClientIp(request.headers), method: request.method, path: pathname + search },
    "收到请求",
  );

  const response = respond(request, requestId);
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

function respond(request: NextRequest, requestId: string): NextResponse {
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
  const response = NextResponse.next({ request: { headers } });
  // 只在打开页面时续期：退出登录是 POST，不能在同一个响应里又把 Cookie 写回去
  if (session && request.method === "GET" && area?.prefix === routes.portal) {
    response.cookies.set(renewedSessionCookie(session));
  }
  return response;
}

const isUnder = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

export const config = {
  // 静态资源和每几秒一次的健康检查不记录
  matcher: ["/((?!_next/|api/health/|.*\\.[a-z0-9]+$).*)"],
};
