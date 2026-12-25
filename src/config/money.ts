const groups = new Intl.NumberFormat("zh-CN");

/** 分转为“¥12,345.60”。全程整数运算，不经过小数（handoff 4.7）。 */
export function formatFen(fen: number): string {
  if (!Number.isSafeInteger(fen)) throw new RangeError("金额必须是以分为单位的整数");
  const amount = Math.abs(fen);
  const cents = amount % 100;
  const sign = fen < 0 ? "-" : "";
  return `${sign}¥${groups.format((amount - cents) / 100)}.${String(cents).padStart(2, "0")}`;
}
