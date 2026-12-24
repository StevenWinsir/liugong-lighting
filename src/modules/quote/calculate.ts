/**
 * 报价的金额计算，浏览器只用它即时显示，以服务端按明细重算的结果为准（handoff R7 易错点）。
 * 全程整数运算：金额为分，数量为百分之一，税率为万分之一。中间结果用大整数，不会溢出或丢精度。
 */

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

const TWO = BigInt(2);
const HUNDRED = BigInt(100);

/** 非负整数相除，四舍五入。 */
function divideRounded(value: bigint, divisor: bigint): number {
  return Number((value * TWO + divisor) / (divisor * TWO));
}

/** 一条明细的金额：数量乘单价，四舍五入到分。 */
export const itemAmount = ({ quantity, unitPrice }: { quantity: number; unitPrice: number }): number =>
  divideRounded(BigInt(quantity) * BigInt(unitPrice), HUNDRED);

export type Totals = { subtotal: number; discount: number; tax: number; total: number };

/** 小计减优惠得到计税金额，税额按合计计算一次并四舍五入到分，不逐条计税。 */
export function calculateTotals({
  items,
  discount,
  taxRate,
}: {
  items: ReadonlyArray<{ quantity: number; unitPrice: number }>;
  discount: number;
  /** 万分之一；还没填时按 0 算 */
  taxRate: number | null;
}): Totals {
  const subtotal = items.reduce((sum, item) => sum + itemAmount(item), 0);
  const base = subtotal - discount;
  const tax = base > 0 ? divideRounded(BigInt(base) * BigInt(taxRate ?? 0), HUNDRED * HUNDRED) : 0;
  return { subtotal, discount, tax, total: base + tax };
}

/** 各付款节点的金额：前面的舍去不足一分的部分，余数归最后一笔，合计必等于总额。 */
export function splitPayments<T extends { percent: number }>(
  total: number,
  milestones: readonly T[],
): (T & { amount: number })[] {
  let rest = total;
  return milestones.map((milestone, index) => {
    const isLast = index === milestones.length - 1;
    const amount = isLast ? rest : Number((BigInt(total) * BigInt(milestone.percent)) / HUNDRED);
    rest -= amount;
    return { ...milestone, amount };
  });
}
