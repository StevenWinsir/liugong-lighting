import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/config/env";
import { messages } from "@/config/messages";
import { routes } from "@/config/routes";
import { getLogger } from "@/server/logger";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/server/request-id";

/** 给每个请求分配编号并记录一行日志。登录跳转在 R3 加入。 */
export function proxy(request: NextRequest): NextResponse {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId);

  getLogger().info(
    { requestId, method: request.method, path: request.nextUrl.pathname + request.nextUrl.search },
    "收到请求",
  );

  // 组件展示页只供开发和验收使用，生产环境一律按不存在处理（R2-07）
  const hidden = isDesignSystem(request.nextUrl.pathname) && getEnv().APP_ENV === "production";
  const response = hidden
    ? new NextResponse(messages.notFoundTitle, {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    : NextResponse.next({ request: { headers } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

function isDesignSystem(pathname: string): boolean {
  return pathname === routes.designSystem || pathname.startsWith(`${routes.designSystem}/`);
}

export const config = {
  // 静态资源和每几秒一次的健康检查不记录
  matcher: ["/((?!_next/|api/health/|.*\\.[a-z0-9]+$).*)"],
};
