import "server-only";
import type { ActionResult } from "@/components/form/action-result";
import { messages } from "@/config/messages";
import type { Uploader } from "@/modules/file";
import { getActor, type Actor } from "@/modules/identity";
import { permitHolderOf } from "@/modules/inquiry";
import { getClientIp } from "@/server/client-ip";
import { AppError, toPublicError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/server/request-id";
import { readPermitCookie } from "./upload-permit";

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
export function toFailure(
  request: Request,
  error: unknown,
): { status: number; message: string; trackingId?: string } {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  if (!(error instanceof AppError)) {
    getLogger().error({ err: error, requestId }, "接口出现未预期的错误");
  }
  return toPublicError(error, requestId);
}

async function requireActor(request: Request): Promise<Actor> {
  const actor = await getActor(request.headers);
  if (!actor) throw new AppError("unauthenticated", "登录已过期，请重新登录后再试。");
  return actor;
}

/** 登录后才能调用的接口：校验来源、取当前用户、执行、统一返回格式。权限由业务函数检查。 */
export const runApi = <T>(request: Request, run: (context: ApiContext) => Promise<T>) =>
  respond(request, async () =>
    run({
      actor: await requireActor(request),
      ip: getClientIp(request.headers),
    }),
  );

/**
 * 上传接口：带 permit=1 时用询单的上传许可，其余要求登录。
 * 由页面明确说明用哪种身份，不猜：登录了别的账号的人，也能打开自己的补传链接。
 */
export const runUploadApi = <T>(request: Request, run: (uploader: Uploader) => Promise<T>) =>
  respond(request, async () => {
    if (new URL(request.url).searchParams.get("permit") !== "1") {
      return run(await requireActor(request));
    }
    const holder = await permitHolderOf(await readPermitCookie());
    if (!holder) {
      throw new AppError(
        "unauthenticated",
        "上传链接已过期。需求已经保存，请用提交时的邮箱登录后继续上传。",
      );
    }
    return run(holder);
  });

async function respond<T>(request: Request, run: () => Promise<T>): Promise<Response> {
  try {
    assertSameOrigin(request);
    const data = await run();
    return Response.json({ ok: true, data } satisfies ActionResult<T>, {
      headers: NO_STORE,
    });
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
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } };
  },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new AppError("invalid_input", parsed.error.issues[0]?.message ?? messages.checkForm);
}

/** 直接下载服务端生成的 Excel 文件。 */
export const xlsxResponse = ({ name, body }: { name: string; body: Buffer<ArrayBuffer> }): Response =>
  new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "X-Content-Type-Options": "nosniff",
      ...NO_STORE,
    },
  });

/** 没登录时打开下载地址，跳到登录页。不用 Response.redirect，它会暴露内部端口。 */
export const loginRedirect = (location: string): Response =>
  new Response(null, { status: 302, headers: { Location: location, ...NO_STORE } });
