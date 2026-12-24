import { APIError } from "better-auth/api";
import { AppError } from "@/server/errors";

/** 取登录组件抛出的错误代码；不是它抛出的返回 undefined。 */
export function authErrorCode(error: unknown): string | undefined {
  if (!(error instanceof APIError)) return undefined;
  const code: unknown = error.body?.code;
  return typeof code === "string" ? code : "UNKNOWN";
}

/**
 * 把登录组件的英文错误换成中文提示。没有登记的代码不猜测，原样抛出，
 * 由上层按“不可预期的错误”记录日志并给出追踪编号。
 */
export async function translateAuthError<T>(
  action: () => Promise<T>,
  known: Readonly<Record<string, string>>,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    const code = authErrorCode(error);
    if (code && Object.hasOwn(known, code)) {
      throw new AppError("invalid_input", known[code]!, { cause: error });
    }
    throw error;
  }
}
