import { NextResponse, type NextRequest } from "next/server";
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

  const response = NextResponse.next({ request: { headers } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  // 静态资源和每几秒一次的健康检查不记录
  matcher: ["/((?!_next/|api/health/|.*\\.[a-z0-9]+$).*)"],
};
