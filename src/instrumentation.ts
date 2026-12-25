import type { Instrumentation } from "next";

export async function register(): Promise<void> {
  // 该值由 Next.js 在构建时替换，用来把只能在 Node.js 中运行的代码排除出 Edge 构建
  // eslint-disable-next-line no-restricted-properties
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { assertEnvOrExit } = await import("@/server/startup");
  assertEnvOrExit("web");
  const { isDevServer } = await import("@/config/env");
  if (isDevServer()) return;
  // 不等待：它要通过网站自己的接口刷新，而网站在这个函数返回后才开始监听
  const { refreshAfterStartup } = await import("@/modules/content");
  void refreshAfterStartup();
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // eslint-disable-next-line no-restricted-properties
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { getLogger } = await import("@/server/logger");
  const { REQUEST_ID_HEADER } = await import("@/server/request-id");
  getLogger().error(
    {
      err: error,
      requestId: request.headers[REQUEST_ID_HEADER],
      method: request.method,
      path: request.path,
      routePath: context.routePath,
      routeType: context.routeType,
    },
    "请求处理出错",
  );
};
