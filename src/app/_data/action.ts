import "server-only";
import { cookies, headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { parseSetCookieHeader, toCookieOptions } from "better-auth/cookies";
import type { z } from "zod";
import { toFieldErrors, type ActionResult } from "@/components/form/action-result";
import { messages } from "@/config/messages";
import { getClientIp } from "@/server/client-ip";
import { AppError, toPublicError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/server/request-id";

export type RequestContext = { headers: Headers; ip: string };

/**
 * 服务端操作的统一外壳：校验输入、执行、把错误转成页面能显示的中文提示。
 * 取当前用户和判断权限在 run 里完成。不可预期的错误只返回追踪编号，详情写日志。
 */
export async function runAction<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  run: (input: z.output<S>, context: RequestContext) => Promise<T>,
): Promise<ActionResult<T>> {
  const requestHeaders = new Headers(await headers());
  try {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        message: messages.checkForm,
        fieldErrors: toFieldErrors(parsed.error.issues),
      };
    }
    const context = { headers: requestHeaders, ip: getClientIp(requestHeaders) };
    return { ok: true, data: await run(parsed.data, context) };
  } catch (error) {
    // 跳转、not-found 由框架用抛错实现，必须放行
    unstable_rethrow(error);
    const requestId = resolveRequestId(requestHeaders.get(REQUEST_ID_HEADER));
    if (!(error instanceof AppError)) {
      getLogger().error({ err: error, requestId }, "服务端操作出现未预期的错误");
    }
    const { message, trackingId } = toPublicError(error, requestId);
    return { ok: false, message, trackingId };
  }
}

/** 把登录组件给出的 Set-Cookie 写入本次响应。 */
export async function writeCookies(setCookies: readonly string[]): Promise<void> {
  const store = await cookies();
  for (const header of setCookies) {
    for (const [name, attributes] of parseSetCookieHeader(header)) {
      store.set(name, attributes.value, toCookieOptions(attributes));
    }
  }
}
