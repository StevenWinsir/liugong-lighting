import { z } from "zod";
import { maxTaxPercent } from "@/config/business";
import { quoteLimits } from "@/config/limits";
import { canTransition, quoteWorkflow } from "@/config/workflow";
import { itemAmount, parseDecimal } from "./calculate";

/** 报价的输入规则和流转规则，浏览器和服务端共用。 */

export type QuoteStatus = keyof typeof quoteWorkflow;

/** 小数一律用文字传递，转成整数后计算，不经过浮点数。 */
const decimal = (decimals: number, message: string) =>
  z.string({ error: message }).transform((value, context) => {
    const parsed = parseDecimal(value, decimals);
    if (parsed !== null) return parsed;
    context.addIssue({ code: "custom", message });
    return z.NEVER;
  });
const yuan = (label: string) =>
  decimal(2, `请填写${label}，最多两位小数，例如 1200.50`).pipe(
    z.number().max(quoteLimits.maxAmountFen, `${label}太大了，请检查有没有多打`),
  );
const wholeNumber = (label: string, { min, max }: { min: number; max: number }) =>
  z.coerce
    .number({ error: `${label}请填写整数` })
    .int(`${label}请填写整数`)
    .min(min, `${label}不能小于 ${min}`)
    .max(max, `${label}不能大于 ${max}`);
const text = (label: string, max: number) => z.string().trim().max(max, `${label}最多 ${max} 个字`);
const requiredText = (label: string, max: number) => text(label, max).min(1, `请填写${label}`);

export const quoteItemSchema = z
  .object({
    name: requiredText("名称", 100),
    description: text("说明", 1000).default(""),
    quantity: decimal(2, "请填写数量，最多两位小数").pipe(
      z
        .number()
        .min(1, "数量要大于 0")
        .max(quoteLimits.maxQuantity * 100, "数量太大了，请检查有没有多打"),
    ),
    unit: requiredText("单位", 20),
    unitPrice: yuan("单价"),
  })
  .refine((item) => itemAmount(item) <= quoteLimits.maxAmountFen, {
    path: ["unitPrice"],
    message: "这一项的金额太大了，请检查数量和单价",
  });

const milestoneSchema = z.object({
  name: requiredText("节点名称", 30),
  percent: wholeNumber("比例", { min: 1, max: 100 }),
});

export const quoteIdSchema = z.object({ quoteId: z.uuid() });
/** 带上页面打开时的版本号，内容已变时拒绝操作。 */
const versioned = quoteIdSchema.extend({ version: z.coerce.number().int().positive() });

/**
 * 保存草稿。小计、税额、总额都不在输入里：浏览器即使传来也会被丢弃，由服务端按明细重算。
 */
export const quoteDraftSchema = versioned
  .extend({
    title: requiredText("项目名称", 100),
    recipient: requiredText("客户名称", 100),
    items: z
      .array(quoteItemSchema)
      .min(1, "请至少填写一项明细")
      .max(quoteLimits.maxItems, `明细最多 ${quoteLimits.maxItems} 项`),
    discount: yuan("优惠"),
    /** 税率百分数，草稿可以先空着 */
    taxRate: z
      .string()
      .trim()
      .transform((value) => value || null)
      .pipe(
        decimal(2, "请填写税率，例如 6")
          .pipe(z.number().max(maxTaxPercent * 100, `税率不能超过 ${maxTaxPercent}%`))
          .nullable(),
      ),
    paymentMilestones: z
      .array(milestoneSchema)
      .min(1, "请至少填写一个付款节点")
      .max(quoteLimits.maxMilestones, `付款节点最多 ${quoteLimits.maxMilestones} 个`)
      .refine((items) => items.reduce((sum, { percent }) => sum + percent, 0) === 100, {
        message: "各付款节点的比例相加要等于 100%",
      }),
    includedRevisions: wholeNumber("修改次数", { min: 0, max: quoteLimits.maxRevisions }),
    validDays: wholeNumber("有效天数", { min: 1, max: quoteLimits.maxValidDays }),
    schedule: text("时间安排", 1000),
    notes: text("说明", 3000),
    internalNote: text("内部备注", 1000),
  })
  .refine(
    ({ items, discount }) => discount <= items.reduce((sum, item) => sum + itemAmount(item), 0),
    { path: ["discount"], message: "优惠不能超过明细合计" },
  );
export type QuoteDraftInput = z.input<typeof quoteDraftSchema>;
export type QuoteDraft = z.output<typeof quoteDraftSchema>;

export const quoteActionSchema = versioned;
export const quoteRejectSchema = versioned.extend({
  reason: requiredText("原因", 500),
});

/** 登记线下确认：必须写明经过并上传凭证，与客户本人操作区分（handoff 12.2）。 */
export const offlineAnswerSchema = versioned.extend({
  answer: z.enum(["accepted", "rejected"], { error: "请选择客户的答复" }),
  note: requiredText("确认经过", 500),
  fileIds: z.array(z.uuid()).min(1, "请上传凭证，例如签字的扫描件或聊天截图").max(10),
});
export type OfflineAnswer = z.output<typeof offlineAnswerSchema>;

/** 操作人。designer、admin 为工作室成员，system 为定时任务和自动替代。 */
export type Operator = "customer" | "designer" | "admin" | "system";

/**
 * 每种流转由谁操作（handoff 10.3）。能到哪些状态以 quoteWorkflow 为准；
 * 有流转没写操作人，或写了不存在的流转，单元测试会失败。
 * 管理员出现在接受、拒绝里，只用于登记线下确认，由 answer.ts 核对凭证。
 */
export const transitionOperators: Readonly<Record<string, readonly Operator[]>> = {
  "draft:sent": ["admin"],
  "draft:voided": ["admin"],
  "sent:accepted": ["customer", "admin"],
  "sent:rejected": ["customer", "admin"],
  "sent:expired": ["system"],
  "sent:superseded": ["system"],
  "rejected:superseded": ["system"],
  "expired:superseded": ["system"],
};

export const mayTransition = (from: QuoteStatus, to: QuoteStatus, operator: Operator): boolean =>
  canTransition(quoteWorkflow, from, to) &&
  (transitionOperators[`${from}:${to}`]?.includes(operator) ?? false);

/** 客户看得到的状态。草稿和作废的草稿是内部内容。 */
export const customerStatuses = [
  "sent",
  "accepted",
  "rejected",
  "expired",
  "superseded",
] as const satisfies readonly QuoteStatus[];
