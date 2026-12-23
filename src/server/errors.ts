import { messages } from "@/config/messages";

export type ErrorKind =
  | "invalid_input"
  | "unauthenticated"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "unavailable";

const STATUS: Record<ErrorKind, number> = {
  invalid_input: 400,
  unauthenticated: 401,
  // 无权限也用 not_found，避免暴露数据是否存在（handoff 12.3）
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  unavailable: 503,
};

/** 可预期的错误，message 是可以直接给用户看的中文提示。其余错误一律视为不可预期。 */
export class AppError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AppError";
  }

  get status(): number {
    return STATUS[this.kind];
  }
}

export type PublicError = { status: number; message: string; trackingId?: string };

/** 转成可以返回给浏览器的内容。不可预期的错误只给追踪编号，详情由调用方写日志。 */
export function toPublicError(error: unknown, trackingId: string): PublicError {
  if (error instanceof AppError) return { status: error.status, message: error.message };
  return { status: 500, message: messages.unexpectedError, trackingId };
}
