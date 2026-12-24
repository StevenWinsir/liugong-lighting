import "server-only";
import type { ActionResult } from "@/components/form/action-result";
import { messages } from "@/config/messages";
import { getActor, type Actor } from "@/modules/identity";
import { getClientIp } from "@/server/client-ip";
import { AppError, toPublicError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/server/request-id";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * 接口路由不受框架的来源校验保护，自行核对（handoff 16.1）：
 * 会改变数据的请求必须来自本站页面。浏览器总会带 Origin，网页脚本改不了它。
 */
function assertSameOrigin(request: Request): void {
  if (request.method === "GET") return;
  const origin = URL.parse(request.headers.get("origin") ?? "")?.host;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || origin !== host) {
    getLogger().warn({ alert: "cross_site_request" }, "来源不是本站的请求被拒绝");
    throw new AppError("not_found", messages.targetNotFound);
  }
}

export type ApiContext = { actor: Actor; ip: string };

/** 把错误转成中文提示。不可预期的错误只返回追踪编号，详情写日志。 */
export function toFailure(request: Request, error: unknown): { status: number; message: string; trackingId?: string } {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  if (!(error instanceof AppError)) {
    getLogger().error({ err: error, requestId }, "接口出现未预期的错误");
  }
  return toPublicError(error, requestId);
}

/** 登录后才能调用的接口：校验来源、取当前用户、执行、统一返回格式。权限由业务函数检查。 */
export async function runApi<T>(
  request: Request,
  run: (context: ApiContext) => Promise<T>,
): Promise<Response> {
  try {
    assertSameOrigin(request);
    const actor = await getActor(request.headers);
    if (!actor) throw new AppError("unauthenticated", "登录已过期，请重新登录后再试。");
    const data = await run({ actor, ip: getClientIp(request.headers) });
    return Response.json({ ok: true, data } satisfies ActionResult<T>, { headers: NO_STORE });
  } catch (error) {
    const { status, message, trackingId } = toFailure(request, error);
    return Response.json({ ok: false, message, trackingId } satisfies ActionResult<T>, {
      status,
      headers: NO_STORE,
    });
  }
}

/** 直接在浏览器里打开的地址出错时，显示一行中文说明。 */
export function plainFailure(request: Request, error: unknown): Response {
  const { status, message } = toFailure(request, error);
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
  });
}

/** 校验接口的参数，不合格时给出第一条原因。 */
export function parseInput<T>(
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new AppError("invalid_input", parsed.error.issues[0]?.message ?? messages.checkForm);
}
