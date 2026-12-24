import { formatDecimal } from "./calculate";

/** 参与对比的内容。只有客户能看到的项目，不含内部备注。 */
export type ComparableQuote = {
  items: ReadonlyArray<{
    name: string;
    description: string;
    /** 百分之一 */
    quantity: number;
    unit: string;
    unitPrice: number;
    amount: number;
  }>;
  discount: number;
  taxRate: number | null;
  total: number;
  paymentMilestones: ReadonlyArray<{ name: string; percent: number }>;
  includedRevisions: number;
  validDays: number;
  schedule: string;
  notes: string;
};

export type QuoteChange = {
  label: string;
  /** null 表示这一版没有 */
  before: string | null;
  after: string | null;
};

type Item = ComparableQuote["items"][number];

/** 找出两版之间的不同（R7-02）。明细按名称对应，同名的按先后顺序。 */
export function compareQuotes(
  before: ComparableQuote,
  after: ComparableQuote,
  formatMoney: (fen: number) => string,
): QuoteChange[] {
  const changes: QuoteChange[] = [];
  const add = (label: string, from: string | null, to: string | null) => {
    if (from !== to) changes.push({ label, before: from, after: to });
  };
  const describe = (item: Item) =>
    [
      `${formatDecimal(item.quantity, 2)} ${item.unit} × ${formatMoney(item.unitPrice)} = ${formatMoney(item.amount)}`,
      item.description,
    ]
      .filter(Boolean)
      .join("\n");

  const remaining = [...before.items];
  for (const item of after.items) {
    const index = remaining.findIndex(({ name }) => name === item.name);
    const previous = index >= 0 ? remaining.splice(index, 1)[0]! : null;
    add(`明细：${item.name}`, previous && describe(previous), describe(item));
  }
  for (const item of remaining) add(`明细：${item.name}`, describe(item), null);

  const percent = (rate: number | null) => (rate === null ? "未填写" : `${formatDecimal(rate, 2)}%`);
  const milestones = (quote: ComparableQuote) =>
    quote.paymentMilestones.map(({ name, percent: value }) => `${name} ${value}%`).join("，");
  add("优惠", formatMoney(before.discount), formatMoney(after.discount));
  add("税率", percent(before.taxRate), percent(after.taxRate));
  add("总额", formatMoney(before.total), formatMoney(after.total));
  add("付款节点", milestones(before), milestones(after));
  add("包含的修改次数", `${before.includedRevisions} 次`, `${after.includedRevisions} 次`);
  add("有效天数", `${before.validDays} 天`, `${after.validDays} 天`);
  add("时间安排", before.schedule || null, after.schedule || null);
  add("说明", before.notes || null, after.notes || null);
  return changes;
}
