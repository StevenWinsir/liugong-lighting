import { z } from "zod";
import { decimal } from "@/config/decimal";
import { financeLimits, quoteLimits } from "@/config/limits";
import { invoiceWorkflow } from "@/config/workflow";
import { formatFen } from "@/config/money";

/** 合同、收款、开票的输入规则，浏览器和服务端共用。金额用文字传递，通过校验后是以分为单位的整数。 */

export type InvoiceStatus = keyof typeof invoiceWorkflow;

const text = (label: string, max: number) => z.string().trim().max(max, `${label}最多 ${max} 个字`);
const requiredText = (label: string, max: number) =>
  z.string({ error: `请填写${label}` }).trim().min(1, `请填写${label}`).max(max, `${label}最多 ${max} 个字`);
const requiredDate = (label: string) => z.iso.date(`请选择${label}`);
const optionalDate = z
  .union([z.literal(""), z.iso.date("请选择正确的日期")], { error: "请选择正确的日期" })
  .default("")
  .transform((value) => value || null);
const yuan = (label: string) =>
  decimal(2, `请填写${label}，最多两位小数，例如 1200.50`).pipe(
    z
      .number()
      .min(1, `${label}要大于 0`)
      .max(quoteLimits.maxAmountFen, `${label}太大了，请检查有没有多打`),
  );

const projectId = z.uuid();
const plan = z.object({
  /** 为空表示新增的节点 */
  id: z.union([z.literal(""), z.uuid()]).default(""),
  name: requiredText("节点名称", 30),
  amount: yuan("应收金额"),
  condition: text("应收条件", 200).default(""),
  dueOn: optionalDate,
});

/** 各节点合计与合同金额的差，0 为一致。页面即时显示，保存时再核对。 */
export const planDifference = (amount: number, plans: ReadonlyArray<{ amount: number }>): number =>
  plans.reduce((sum, item) => sum + item.amount, 0) - amount;

export const contractSchema = z
  .object({
    projectId,
    /** 打开页面时的版本号，还没有登记过合同时为 0 */
    version: z.coerce.number().int().min(0),
    /** 不填时由系统编号 */
    number: text("合同编号", 60).default(""),
    amount: yuan("合同金额"),
    signedOn: optionalDate,
    plans: z
      .array(plan)
      .min(1, "请至少填写一个收款节点")
      .max(financeLimits.maxPlans, `收款节点最多 ${financeLimits.maxPlans} 个`),
    /** 新上传的扫描件 */
    fileIds: z.array(z.uuid()).max(financeLimits.maxContractFiles).default([]),
  })
  .superRefine(({ amount, plans }, context) => {
    const difference = planDifference(amount, plans);
    if (difference === 0) return;
    context.addIssue({
      code: "custom",
      path: ["plans"],
      message: `各节点合计${difference > 0 ? "多出" : "还差"} ${formatFen(Math.abs(difference))}，要与合同金额一致才能保存`,
    });
  });
export type ContractInput = z.output<typeof contractSchema>;

export const contractFileSchema = z.object({ projectId, fileId: z.uuid() });

export const paymentSchema = z.object({
  planId: z.uuid({ error: "请选择收款节点" }),
  amount: yuan("实收金额"),
  receivedOn: requiredDate("到账日期"),
  payer: requiredText("付款方", 100),
  note: text("备注", 500).default(""),
  fileIds: z.array(z.uuid()).max(10).default([]),
  /** 页面生成的编号：双击或网络重试时相同，只登记一次 */
  recordId: z.uuid(),
});
export type PaymentInput = z.output<typeof paymentSchema>;

export const reversalSchema = z.object({
  recordId: z.uuid(),
  reason: requiredText("冲销原因", 500),
});

/** 统一社会信用代码 18 位，部分老单位和个体户为 15 或 20 位。 */
const taxNumber = z
  .string({ error: "请填写税号" })
  .trim()
  .toUpperCase()
  .regex(/^[0-9A-Z]{15,20}$/, "税号应为 15 至 20 位数字和字母，请核对");

export const invoiceProfileSchema = z
  .object({
    title: requiredText("发票抬头", 100),
    taxNumber,
    email: z
      .union([z.literal(""), z.email("邮箱格式不正确，请检查")])
      .default("")
      .transform((value) => value.toLowerCase() || null),
    phone: text("联系电话", 30).default("").transform((value) => value || null),
    address: text("收件地址", 200).default("").transform((value) => value || null),
  })
  .refine(({ email, address }) => email || address, {
    path: ["email"],
    message: "请填写接收发票的邮箱；要纸质发票的，请填写收件地址",
  });
export type InvoiceProfileInput = z.output<typeof invoiceProfileSchema>;

export const invoiceSchema = z.object({
  projectId,
  title: requiredText("发票抬头", 100),
  taxNumber,
  amount: yuan("开票金额"),
});
export type InvoiceInput = z.output<typeof invoiceSchema>;

export const invoiceIssueSchema = z.object({
  invoiceId: z.uuid(),
  number: requiredText("发票号码", 60),
  issuedOn: requiredDate("开票日期"),
  fileIds: z.array(z.uuid()).length(1, "请上传一份发票文件"),
});
export const invoiceVoidSchema = z.object({
  invoiceId: z.uuid(),
  reason: requiredText("作废原因", 500),
});
