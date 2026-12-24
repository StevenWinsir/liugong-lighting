import { z } from "zod";
import {
  budgetRanges,
  buildingHeights,
  buildingTypes,
  followUpMethods,
  inquiryAttachmentTypes,
  inquiryCloseReasons,
  inquiryInvalidReasons,
  inquiryReopenReasons,
  projectAreas,
  serviceTypes,
} from "@/config/business";
import { canTransition, inquiryWorkflow } from "@/config/workflow";
import { uploadFileFields, withUploadLimits } from "@/modules/file/client";
import { contactPhoneSchema, requestCodeSchema } from "@/modules/identity/client";

/** 询单的输入规则和流转规则，浏览器和服务端共用。 */

export type InquiryStatus = keyof typeof inquiryWorkflow;
export type ServiceType = keyof typeof serviceTypes;

type Keys<T extends object> = [keyof T & string, ...(keyof T & string)[]];
const keysOf = <T extends object>(options: T) => Object.keys(options) as Keys<T>;

const choice = <T extends object>(options: T, message: string) => z.enum(keysOf(options), { error: message });
/** 选填的下拉项：没选时为空，存为 null。 */
const optionalChoice = <T extends object>(options: T) =>
  z
    .union([z.literal(""), z.enum(keysOf(options))], { error: "请从列表中选择" })
    .default("")
    .transform((value) => value || null);
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label}最多 ${max} 个字`)
    .default("")
    .transform((value) => value || null);
const optionalDate = z
  .union([z.literal(""), z.iso.date("请选择正确的日期")], { error: "请选择正确的日期" })
  .default("")
  .transform((value) => value || null);

const projectFields = {
  buildingType: choice(buildingTypes, "请选择建筑类型"),
  city: z.string({ error: "请填写所在城市" }).trim().min(1, "请填写所在城市").max(50, "所在城市最多 50 个字"),
  projectName: optionalText(100, "项目名称"),
  height: optionalChoice(buildingHeights),
  area: optionalChoice(projectAreas),
};
const requirementFields = {
  services: z
    .array(z.enum(keysOf(serviceTypes)), { error: "请至少选择一项服务" })
    .min(1, "请至少选择一项服务")
    .max(keysOf(serviceTypes).length)
    .transform((values) => [...new Set(values)]),
  budgetRange: optionalChoice(budgetRanges),
  expectedDate: optionalDate,
  description: z.string().trim().max(2000, "需求说明最多 2000 个字，更多内容请放到附件里").default(""),
};
const contactName = z
  .string({ error: "请填写联系人" })
  .trim()
  .min(1, "请填写联系人")
  .max(50, "联系人最多 50 个字");
const contactFields = {
  contactName,
  email: requestCodeSchema.shape.email,
  phone: contactPhoneSchema,
};

/** 三步表单每一步的规则，最后一步合并后提交（R6-01）。 */
export const inquirySteps = {
  project: z.object(projectFields),
  requirements: z.object(requirementFields),
  contact: z.object({
    ...contactFields,
    /** 必须由客户主动勾选（handoff 16.2） */
    consent: z.literal(true, { error: "请先阅读并勾选同意" }),
  }),
} as const;

export const inquiryFormSchema = z.object({
  ...projectFields,
  ...requirementFields,
  ...inquirySteps.contact.shape,
});
export type InquiryFormInput = z.input<typeof inquiryFormSchema>;

/** 站内路径，只用于了解客户从哪里来，不合格时忽略。 */
const sourcePage = z
  .string()
  .regex(/^\/(?!\/)[^\s]*$/)
  .max(200)
  .nullable()
  .catch(null);

export const submissionSchema = inquiryFormSchema.extend({
  /** 页面生成的提交编号，重试时不变 */
  submissionKey: z.uuid(),
  sourcePage,
  /** 隐藏字段，真人看不到，填了的就是程序 */
  website: z.string().max(500).catch("filled"),
  /** 从打开表单到提交的毫秒数 */
  elapsedMs: z.number().int().nonnegative().catch(0),
});
export type Submission = z.output<typeof submissionSchema>;

const optionalEmail = z
  .union([z.literal(""), requestCodeSchema.shape.email], { error: "请输入正确的邮箱，例如 name@example.com" })
  .default("")
  .transform((value) => value || null);

/** 员工修改和代录入：客户可能只留了电话，邮箱选填。 */
const staffFields = {
  ...projectFields,
  ...requirementFields,
  contactName,
  phone: contactPhoneSchema,
  email: optionalEmail,
};
export const staffInquirySchema = z
  .object({
    ...staffFields,
    submissionKey: z.uuid(),
    /** 给客户发回执邮件 */
    sendReceipt: z.boolean().default(false),
  })
  .refine((input) => !input.sendReceipt || input.email, {
    path: ["email"],
    message: "要发回执邮件，请先填写客户的邮箱",
  });
export type StaffInquiryInput = z.output<typeof staffInquirySchema>;

export const inquiryIdSchema = z.object({ inquiryId: z.uuid() });
const versioned = inquiryIdSchema.extend({ version: z.coerce.number().int().positive() });

export const inquiryUpdateSchema = versioned.extend(staffFields);
export type InquiryUpdate = z.output<typeof inquiryUpdateSchema>;

export const assignmentSchema = versioned.extend({
  assigneeId: z.uuid({ error: "请选择负责人" }),
});

const followUpMethodKeys = keysOf(followUpMethods).filter((key) => key !== "statement");
/** 可以手选的跟进方式。 */
export const manualFollowUpMethods = followUpMethodKeys as [
  Exclude<keyof typeof followUpMethods, "statement">,
];
export const followUpSchema = inquiryIdSchema.extend({
  method: z.enum(manualFollowUpMethods, { error: "请选择跟进方式" }),
  content: z.string({ error: "请填写跟进内容" }).trim().min(1, "请填写跟进内容").max(2000, "跟进内容最多 2000 个字"),
  nextFollowUpOn: optionalDate,
});
export type FollowUpInput = z.output<typeof followUpSchema>;

export const supplementSchema = inquiryIdSchema.extend({
  message: z.string().trim().max(400, "补充说明最多 400 个字").default(""),
});

export const attachmentUploadSchema = withUploadLimits(
  "inquiryAttachment",
  z.object({
    ...uploadFileFields,
    inquiryId: z.uuid(),
    category: z.enum(keysOf(inquiryAttachmentTypes), { error: "请选择资料类别" }),
  }),
);
export type AttachmentUpload = z.output<typeof attachmentUploadSchema>;

/** 操作人与询单的关系。system 为报价等流程自动触发，R7 接入。 */
export type Operator = "customer" | "staff" | "assignee" | "admin" | "system";

/**
 * 每种流转由谁操作（handoff 10.2）。能到哪些状态以 inquiryWorkflow 为准，这里只补充操作人；
 * 有流转没写操作人，或写了不存在的流转，单元测试会失败。staff 为任何工作室成员。
 */
export const transitionOperators: Readonly<Record<string, readonly Operator[]>> = {
  "new:evaluating": ["staff"],
  "new:invalid": ["staff"],
  "evaluating:awaiting_info": ["assignee", "admin"],
  "evaluating:quoted": ["system"],
  "evaluating:closed": ["assignee", "admin"],
  "awaiting_info:evaluating": ["customer", "staff"],
  "awaiting_info:closed": ["assignee", "admin"],
  "quoted:won": ["system"],
  "quoted:evaluating": ["system", "admin"],
  "quoted:closed": ["system", "admin"],
  "closed:evaluating": ["admin"],
  "invalid:evaluating": ["admin"],
};

export function mayTransition(from: InquiryStatus, to: InquiryStatus, operators: readonly Operator[]): boolean {
  if (!canTransition(inquiryWorkflow, from, to)) return false;
  return operators.some((operator) => transitionOperators[`${from}:${to}`]?.includes(operator));
}

/** 当前操作人可以转到的状态，页面据此显示按钮。 */
export const nextStatuses = (from: InquiryStatus, operators: readonly Operator[]): InquiryStatus[] =>
  (inquiryWorkflow[from].next as readonly InquiryStatus[]).filter((to) => mayTransition(from, to, operators));

/** 还在处理中的状态：可以指定负责人、约定跟进、补充资料。 */
export const openStatuses = ["new", "evaluating", "awaiting_info", "quoted"] as const satisfies readonly InquiryStatus[];
export const isOpen = (status: InquiryStatus) => (openStatuses as readonly string[]).includes(status);

/** 这次流转要选的原因。不需要原因的返回 null。 */
export function reasonsFor(from: InquiryStatus, to: InquiryStatus): Readonly<Record<string, string>> | null {
  if (to === "closed") return inquiryCloseReasons;
  if (to === "invalid") return inquiryInvalidReasons;
  if (from === "closed" || from === "invalid") return inquiryReopenReasons;
  return null;
}

export const transitionSchema = versioned
  .extend({
    from: z.enum(keysOf(inquiryWorkflow)),
    to: z.enum(keysOf(inquiryWorkflow)),
    assigneeId: z.union([z.literal(""), z.uuid()]).default("").transform((value) => value || null),
    /** 写给客户看的所缺内容 */
    missingInfo: z.string().trim().max(400, "所缺内容最多 400 个字").default(""),
    reason: z.string().max(30).default(""),
    note: z.string().trim().max(300, "补充说明最多 300 个字").default(""),
  })
  .superRefine((input, context) => {
    const reject = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    if (input.from === "new" && input.to === "evaluating" && !input.assigneeId) {
      reject("assigneeId", "请选择负责人");
    }
    if (input.to === "awaiting_info" && !input.missingInfo) {
      reject("missingInfo", "请写明需要客户补充什么，客户会看到这段话");
    }
    const reasons = reasonsFor(input.from, input.to);
    if (!reasons) return;
    if (!Object.hasOwn(reasons, input.reason)) reject("reason", "请选择原因");
    else if (input.reason === "other" && !input.note) reject("note", "选“其他”时请写明原因");
  });
export type TransitionInput = z.output<typeof transitionSchema>;
