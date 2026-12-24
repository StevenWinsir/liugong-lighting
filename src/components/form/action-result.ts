/** 服务端操作的返回格式。fieldErrors 的键是表单项名称，显示在对应表单项下方。 */
export type ActionFailure = {
  ok: false;
  message: string;
  fieldErrors?: Readonly<Record<string, string>>;
  /** 不可预期的错误才有，用于在日志里查找 */
  trackingId?: string;
};
export type ActionResult<T = null> = { ok: true; data: T } | ActionFailure;

/** 确认弹窗靠抛错得知失败，把返回的失败结果转成错误。 */
export async function orThrow(result: Promise<ActionResult<unknown>>): Promise<void> {
  const settled = await result;
  if (!settled.ok) throw new Error(settled.message);
}

type Issue = { path: PropertyKey[]; message: string };

/** 把校验问题按表单项归类，每项只取第一条。 */
export function toFieldErrors(issues: readonly Issue[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const { path, message } of issues) errors[String(path[0] ?? "")] ??= message;
  return errors;
}
