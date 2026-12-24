import { describe, expect, it } from "vitest";
import { quoteWorkflow } from "@/config/workflow";
import {
  calculateTotals,
  formatDecimal,
  itemAmount,
  parseDecimal,
  splitPayments,
} from "@/modules/quote/calculate";
import { compareQuotes, type ComparableQuote } from "@/modules/quote/compare";
import {
  mayTransition,
  offlineAnswerSchema,
  quoteDraftSchema,
  transitionOperators,
  type Operator,
  type QuoteStatus,
} from "@/modules/quote/rules";

const yuan = (text: string) => parseDecimal(text, 2)!;

/**
 * R7-T1：10 组含小数、优惠、税率的明细。预期金额用另外的十进制计算工具逐分算出，
 * 不是由本系统的代码得到的。依次为：明细（数量、单价）、优惠、税率、各项金额、小计、税额、总额。
 */
const cases: [[string, string][], string, string, string[], string, string, string][] = [
  [[["1", "12000"]], "0", "6", ["12000.00"], "12000.00", "720.00", "12720.00"],
  [[["2.5", "1234.56"], ["1", "0.01"]], "0", "6", ["3086.40", "0.01"], "3086.41", "185.18", "3271.59"],
  [[["0.33", "99.99"], ["3", "33.33"]], "0.01", "3", ["33.00", "99.99"], "132.99", "3.99", "136.97"],
  [[["1250.75", "18.80"], ["860.4", "6.55"]], "1500", "6", ["23514.10", "5635.62"], "29149.72", "1658.98", "29308.70"],
  [[["7", "0.07"], ["0.01", "0.5"]], "0", "13", ["0.49", "0.01"], "0.50", "0.07", "0.57"],
  [[["1", "9999.99"], ["1", "0.02"], ["1", "100.49"]], "100.5", "1", ["9999.99", "0.02", "100.49"], "10100.50", "100.00", "10100.00"],
  [[["12.34", "56.78"], ["23.45", "67.89"], ["34.56", "78.90"]], "88.88", "6", ["700.67", "1592.02", "2726.78"], "5019.47", "295.84", "5226.43"],
  [[["3", "1000.05"]], "3000.15", "6", ["3000.15"], "3000.15", "0.00", "0.00"],
  [[["999999.99", "87.65"]], "12345.67", "9", ["87649999.12"], "87649999.12", "7887388.81", "95525042.26"],
  [[["1.5", "0.03"], ["2.5", "0.01"], ["0.05", "0.1"], ["4", "2499.99"]], "0", "6.5", ["0.05", "0.03", "0.01", "9999.96"], "10000.05", "650.00", "10650.05"],
];

describe("报价金额（R7-T1）", () => {
  it.each(cases.map((row, index) => [index + 1, ...row] as const))(
    "第 %i 组与人工核算逐分一致",
    (_index, rows, discount, rate, amounts, subtotal, tax, total) => {
      const items = rows.map(([quantity, unitPrice]) => ({
        quantity: yuan(quantity),
        unitPrice: yuan(unitPrice),
      }));
      expect(items.map(itemAmount)).toEqual(amounts.map(yuan));
      expect(calculateTotals({ items, discount: yuan(discount), taxRate: yuan(rate) })).toEqual({
        subtotal: yuan(subtotal),
        discount: yuan(discount),
        tax: yuan(tax),
        total: yuan(total),
      });
    },
  );

  it("税额按合计计算一次，不逐条计税", () => {
    // 逐条计税时每条 0.05 元的 6% 舍为 0，三条合计仍为 0；按合计是 0.009，进为 0.01
    const items = Array.from({ length: 3 }, () => ({ quantity: 100, unitPrice: 5 }));
    expect(calculateTotals({ items, discount: 0, taxRate: 600 }).tax).toBe(1);
  });

  it("没填税率时按 0 计", () => {
    expect(calculateTotals({ items: [{ quantity: 100, unitPrice: 100 }], discount: 0, taxRate: null })).toEqual({
      subtotal: 100,
      discount: 0,
      tax: 0,
      total: 100,
    });
  });

  it.each([
    [10_000, [40, 30, 30], [4000, 3000, 3000]],
    [10_001, [40, 30, 30], [4000, 3000, 3001]],
    [100, [33, 33, 34], [33, 33, 34]],
    [1, [50, 50], [0, 1]],
    [999, [100], [999]],
  ])("总额 %i 分按比例拆分，合计不差一分", (total, percents, amounts) => {
    const result = splitPayments(total, percents.map((percent) => ({ name: "节点", percent })));
    expect(result.map(({ amount }) => amount)).toEqual(amounts);
    expect(result.reduce((sum, { amount }) => sum + amount, 0)).toBe(total);
  });

  it.each([
    ["1,234.5", 123450],
    ["1，234.05", 123405],
    [" 8 ", 800],
    ["8.", 800],
    ["0.10", 10],
    ["1.234", null],
    ["-1", null],
    ["1e3", null],
    ["", null],
    [".5", null],
    ["12元", null],
  ])("把“%s”读成 %s", (text, value) => {
    expect(parseDecimal(text, 2)).toBe(value);
  });

  it.each([
    [123450, "1234.5"],
    [123400, "1234"],
    [5, "0.05"],
    [0, "0"],
  ])("把 %i 写成“%s”", (value, text) => {
    expect(formatDecimal(value, 2)).toBe(text);
  });
});

/** handoff 10.3 的流转表，照文档另写一份，不从代码推导。 */
const expected: Record<string, Operator[]> = {
  "draft:sent": ["admin"],
  "draft:voided": ["admin"],
  "sent:accepted": ["admin", "customer"],
  "sent:rejected": ["admin", "customer"],
  "sent:expired": ["system"],
  "sent:superseded": ["system"],
  "rejected:superseded": ["system"],
  "expired:superseded": ["system"],
};
const everyone: Operator[] = ["customer", "designer", "admin", "system"];
const statuses = Object.keys(quoteWorkflow) as QuoteStatus[];

describe("报价流转规则", () => {
  it("每种流转都写明了操作人，没有多余的", () => {
    const declared = statuses.flatMap((from) => quoteWorkflow[from].next.map((to) => `${from}:${to}`));
    expect(Object.keys(transitionOperators).sort()).toEqual(declared.sort());
  });

  it.each(statuses.flatMap((from) => statuses.map((to) => [from, to] as const)))(
    "%s → %s 的操作人与文档一致",
    (from, to) => {
      const allowed = everyone.filter((operator) => mayTransition(from, to, operator));
      expect(allowed.sort()).toEqual(expected[`${from}:${to}`] ?? []);
    },
  );
});

const draft = (overrides: Record<string, unknown> = {}) => ({
  quoteId: "3f0f5f0e-3c58-4bd0-9d53-9f2e3ad2f3b1",
  version: 1,
  title: "某某大桥",
  recipient: "李工",
  items: [{ name: "效果图", description: "", quantity: "2.5", unit: "张", unitPrice: "1200.5" }],
  discount: "0",
  taxRate: "6",
  paymentMilestones: [
    { name: "签约", percent: "40" },
    { name: "交付", percent: "60" },
  ],
  includedRevisions: "3",
  validDays: "15",
  schedule: "",
  notes: "",
  internalNote: "",
  ...overrides,
});
const problems = (overrides: Record<string, unknown>) => {
  const result = quoteDraftSchema.safeParse(draft(overrides));
  return result.success ? [] : result.error.issues.map(({ path, message }) => `${path.join(".")}：${message}`);
};
const item = (overrides: Record<string, unknown>) => ({
  items: [{ name: "效果图", quantity: "1", unit: "张", unitPrice: "1", ...overrides }],
});

describe("报价草稿的输入规则", () => {
  it("小数转成整数，浏览器多传的金额一律丢弃（R7-T2）", () => {
    const parsed = quoteDraftSchema.parse(draft({ total: 1, subtotal: 1, tax: 0, status: "accepted" }));
    expect(parsed.items[0]).toEqual({ name: "效果图", description: "", quantity: 250, unit: "张", unitPrice: 120050 });
    expect(parsed).toMatchObject({ taxRate: 600, discount: 0, includedRevisions: 3, validDays: 15 });
    for (const key of ["total", "subtotal", "tax", "status"]) expect(parsed).not.toHaveProperty(key);
  });

  it("税率可以先空着", () => {
    expect(quoteDraftSchema.parse(draft({ taxRate: "" })).taxRate).toBeNull();
  });

  it.each([
    [{ items: [] }, "items：请至少填写一项明细"],
    [item({ quantity: "0" }), "items.0.quantity：数量要大于 0"],
    [item({ quantity: "1.234" }), "items.0.quantity：请填写数量"],
    [item({ quantity: "9999999" }), "items.0.quantity：数量太大"],
    [item({ unitPrice: "-5" }), "items.0.unitPrice：请填写单价"],
    [item({ unitPrice: "999999999" }), "items.0.unitPrice：单价太大"],
    [item({ quantity: "1000000", unitPrice: "1000" }), "items.0.unitPrice：这一项的金额太大"],
    [item({ name: " " }), "items.0.name：请填写名称"],
    [{ discount: "3001.26" }, "discount：优惠不能超过明细合计"],
    [{ taxRate: "60" }, "taxRate：税率不能超过 20%"],
    [{ taxRate: "六" }, "taxRate：请填写税率"],
    [{ paymentMilestones: [{ name: "签约", percent: 99 }] }, "paymentMilestones：各付款节点的比例相加要等于 100%"],
    [{ paymentMilestones: [{ name: "签约", percent: 0 }, { name: "交付", percent: 100 }] }, "paymentMilestones.0.percent：比例不能小于 1"],
    [{ validDays: "0" }, "validDays：有效天数不能小于 1"],
    [{ includedRevisions: "2.5" }, "includedRevisions：修改次数请填写整数"],
  ])("拦下不合格的内容 %#", (overrides, message) => {
    expect(problems(overrides).join("\n")).toContain(message);
  });

  it("登记线下确认必须写明经过并附凭证（R7-T6）", () => {
    const { quoteId } = draft();
    const base = { quoteId, version: 1, answer: "accepted" };
    const result = offlineAnswerSchema.safeParse({ ...base, note: " ", fileIds: [] });
    expect(result.error!.issues.map(({ message }) => message)).toEqual([
      "请填写确认经过",
      "请上传凭证，例如签字的扫描件或聊天截图",
    ]);
  });
});

describe("新旧版本对比", () => {
  const quote = (overrides: Partial<ComparableQuote> = {}): ComparableQuote => ({
    items: [
      { name: "效果图", description: "", quantity: 100, unit: "张", unitPrice: 100, amount: 100 },
      { name: "三维建模", description: "", quantity: 100, unit: "项", unitPrice: 200, amount: 200 },
    ],
    discount: 0,
    taxRate: 600,
    total: 318,
    paymentMilestones: [{ name: "签约", percent: 100 }],
    includedRevisions: 3,
    validDays: 15,
    schedule: "",
    notes: "",
    ...overrides,
  });
  const show = (fen: number) => `${fen}分`;

  it("内容一样时没有差异", () => {
    expect(compareQuotes(quote(), quote(), show)).toEqual([]);
  });

  it("列出增加、删除和修改的部分", () => {
    const after = quote({
      items: [
        { name: "效果图", description: "含日夜两版", quantity: 200, unit: "张", unitPrice: 100, amount: 200 },
        { name: "现场调试", description: "", quantity: 100, unit: "次", unitPrice: 50, amount: 50 },
      ],
      taxRate: null,
      total: 250,
      paymentMilestones: [{ name: "签约", percent: 50 }, { name: "交付", percent: 50 }],
      includedRevisions: 2,
      validDays: 30,
      schedule: "20 个工作日",
    });
    expect(compareQuotes(quote(), after, show)).toEqual([
      { label: "明细：效果图", before: "1 张 × 100分 = 100分", after: "2 张 × 100分 = 200分\n含日夜两版" },
      { label: "明细：现场调试", before: null, after: "1 次 × 50分 = 50分" },
      { label: "明细：三维建模", before: "1 项 × 200分 = 200分", after: null },
      { label: "税率", before: "6%", after: "未填写" },
      { label: "总额", before: "318分", after: "250分" },
      { label: "付款节点", before: "签约 100%", after: "签约 50%，交付 50%" },
      { label: "包含的修改次数", before: "3 次", after: "2 次" },
      { label: "有效天数", before: "15 天", after: "30 天" },
      { label: "时间安排", before: null, after: "20 个工作日" },
    ]);
  });
});
