import { z } from "zod";

/** 小数的读写：一律用文字传递、转成整数后计算，不经过浮点数（handoff 4.7）。浏览器和服务端共用。 */

/** 把“1,234.50”这类文字转成整数，decimals 为允许的小数位数。格式不对返回 null。 */
export function parseDecimal(text: string, decimals: number): number | null {
  const match = /^(\d{1,12})(?:\.(\d*))?$/.exec(text.trim().replaceAll(/[,，]/g, ""));
  if (!match) return null;
  const [, whole = "", fraction = ""] = match;
  if (fraction.length > decimals) return null;
  return Number(`${whole}${fraction.padEnd(decimals, "0")}`);
}

/** 整数转回可以编辑的文字，去掉多余的零：123450 转为“1234.5”。 */
export function formatDecimal(value: number, decimals: number): string {
  const digits = String(value).padStart(decimals + 1, "0");
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  return digits.slice(0, digits.length - decimals) + (fraction ? `.${fraction}` : "");
}

/** 表单里的小数，通过校验后是整数。 */
export const decimal = (decimals: number, message: string) =>
  z.string({ error: message }).transform((value, context) => {
    const parsed = parseDecimal(value, decimals);
    if (parsed !== null) return parsed;
    context.addIssue({ code: "custom", message });
    return z.NEVER;
  });
