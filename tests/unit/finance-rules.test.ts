import { describe, expect, it } from "vitest";
import { formatDecimal, parseDecimal } from "@/config/decimal";
import { formatFen } from "@/config/money";
import { canTransition, invoiceWorkflow } from "@/config/workflow";
import {
  contractSchema,
  invoiceProfileSchema,
  invoiceSchema,
  paymentSchema,
  planDifference,
  reversalSchema,
} from "@/modules/finance/rules";

const id = "3f0f5f0e-3c58-4bd0-9d53-9f2e3ad2f3b1";
const messagesOf = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map(({ message }) => message) ?? [];

describe("合同规则（R8-T1）", () => {
  const contract = (plans: unknown[], amount = "10000") =>
    contractSchema.safeParse({ projectId: id, version: 0, amount, plans });
  const plan = (amount: string, extra = {}) => ({ name: "签约", amount, ...extra });

  it("各节点合计必须等于合同金额，差一分也不行", () => {
    expect(contract([plan("4000"), plan("6000")]).success).toBe(true);
    expect(contract([plan("3333.33"), plan("3333.33"), plan("3333.34")]).success).toBe(true);
    expect(messagesOf(contract([plan("4000"), plan("5999.99")]))[0]).toContain("还差 ¥0.01");
    expect(messagesOf(contract([plan("4000"), plan("6000.01")]))[0]).toContain("多出 ¥0.01");
  });

  it("金额用整数分计算，不受小数误差影响", () => {
    const plans = Array.from({ length: 10 }, () => ({ amount: parseDecimal("0.1", 2)! }));
    expect(planDifference(parseDecimal("1", 2)!, plans)).toBe(0);
    expect(formatDecimal(123_456, 2)).toBe("1234.56");
    expect(formatFen(-299_999)).toMatch(/2,999\.99/);
  });

  it("至少一个节点；金额要大于 0、最多两位小数；日期可以不填", () => {
    expect(messagesOf(contract([]))).toContain("请至少填写一个收款节点");
    expect(contract([plan("0"), plan("10000")]).success).toBe(false);
    expect(contract([plan("10000.001")], "10000.001").success).toBe(false);
    expect(contract([plan("-1"), plan("10001")]).success).toBe(false);
    expect(contract([plan("10000", { dueOn: "" })]).data!.plans[0]!.dueOn).toBeNull();
    expect(contract([plan("10000", { dueOn: "2026-02-30" })]).success).toBe(false);
  });
});

describe("收款与开票规则", () => {
  const payment = { planId: id, amount: "1200.50", receivedOn: "2026-01-06", payer: "某某置业", recordId: id };

  it("实收金额不能为 0 或负数，更正只能走冲销，冲销要写原因", () => {
    expect(paymentSchema.parse(payment).amount).toBe(120_050);
    for (const amount of ["0", "-5", "", "一千"]) {
      expect(paymentSchema.safeParse({ ...payment, amount }).success, amount).toBe(false);
    }
    expect(paymentSchema.safeParse({ ...payment, payer: " " }).success).toBe(false);
    expect(messagesOf(reversalSchema.safeParse({ recordId: id, reason: " " }))).toEqual(["请填写冲销原因"]);
  });

  it("税号 15 至 20 位，自动转大写；邮箱和收件地址至少填一个", () => {
    const profile = { title: "某某置业有限公司", taxNumber: " 91330100ma2abcde1x " };
    expect(invoiceProfileSchema.parse({ ...profile, address: "杭州市" }).taxNumber).toBe("91330100MA2ABCDE1X");
    expect(messagesOf(invoiceProfileSchema.safeParse(profile))[0]).toContain("接收发票的邮箱");
    for (const taxNumber of ["123", "91330100-MA2ABCDE1X", "9".repeat(21)]) {
      expect(invoiceSchema.safeParse({ projectId: id, title: "甲", taxNumber, amount: "1" }).success, taxNumber).toBe(false);
    }
  });

  it("发票只能由待开具变为已开具，作废后不能恢复", () => {
    expect(canTransition(invoiceWorkflow, "pending", "issued")).toBe(true);
    expect(canTransition(invoiceWorkflow, "issued", "voided")).toBe(true);
    expect(canTransition(invoiceWorkflow, "issued", "pending")).toBe(false);
    expect(canTransition(invoiceWorkflow, "voided", "issued")).toBe(false);
  });
});
