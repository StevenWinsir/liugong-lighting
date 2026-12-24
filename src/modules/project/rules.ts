import { z } from "zod";
import { deliverableFileKinds, deliverableTypes, projectRoles } from "@/config/business";
import { projectLimits, quoteLimits } from "@/config/limits";
import type { UploadScene } from "@/config/upload";
import { canTransition, deliverableWorkflow, projectWorkflow } from "@/config/workflow";
import { uploadFileFields, withUploadLimits } from "@/modules/file/client";

/** 项目与成果的输入规则和流转规则，浏览器和服务端共用。 */

export type ProjectStatus = keyof typeof projectWorkflow;
export type DeliverableStatus = keyof typeof deliverableWorkflow;
export type FileKind = keyof typeof deliverableFileKinds;
export type ProjectRole = keyof typeof projectRoles;

type Keys<T extends object> = [keyof T & string, ...(keyof T & string)[]];
const keysOf = <T extends object>(options: T) => Object.keys(options) as Keys<T>;

const text = (label: string, max: number) => z.string().trim().max(max, `${label}最多 ${max} 个字`);
const requiredText = (label: string, max: number) =>
  z.string({ error: `请填写${label}` }).trim().min(1, `请填写${label}`).max(max, `${label}最多 ${max} 个字`);
const optionalDate = z
  .union([z.literal(""), z.iso.date("请选择正确的日期")], { error: "请选择正确的日期" })
  .default("")
  .transform((value) => value || null);
const optionalId = z
  .union([z.literal(""), z.uuid()], { error: "请从列表中选择" })
  .default("")
  .transform((value) => value || null);
const revisions = (min: number) =>
  z.coerce
    .number({ error: "请填写整数" })
    .int("请填写整数")
    .min(min, `不能小于 ${min}`)
    .max(quoteLimits.maxRevisions, `不能大于 ${quoteLimits.maxRevisions}`);

export const projectIdSchema = z.object({ projectId: z.uuid() });
/** 带上页面打开时的版本号，内容已变时拒绝操作。 */
const versionedProject = projectIdSchema.extend({ version: z.coerce.number().int().positive() });

export const projectPlanSchema = versionedProject
  .extend({
    name: requiredText("项目名称", 100),
    managerId: optionalId,
    plannedStartOn: optionalDate,
    plannedDeliveryOn: optionalDate,
  })
  .refine(
    ({ plannedStartOn, plannedDeliveryOn }) =>
      !plannedStartOn || !plannedDeliveryOn || plannedDeliveryOn >= plannedStartOn,
    { path: ["plannedDeliveryOn"], message: "计划交付日期不能早于开始日期" },
  );
export type ProjectPlan = z.output<typeof projectPlanSchema>;

export const projectMemberSchema = projectIdSchema.extend({
  userId: z.uuid({ error: "请选择成员" }),
  role: z.enum(keysOf(projectRoles), { error: "请选择分工" }),
});
export const projectMemberRemovalSchema = projectIdSchema.extend({ userId: z.uuid() });

export const milestoneSchema = projectIdSchema.extend({
  /** 为空表示新增 */
  milestoneId: optionalId,
  name: requiredText("里程碑名称", 60),
  plannedOn: optionalDate,
  completedOn: optionalDate,
});
export type MilestoneInput = z.output<typeof milestoneSchema>;
export const milestoneRemovalSchema = projectIdSchema.extend({ milestoneId: z.uuid() });

/** 每种项目流转要写什么。没有列出的不用写。 */
export const transitionNeeds: Readonly<Record<string, { reason?: string; settlement?: boolean }>> = {
  "pending:in_progress": { reason: "首笔款还没有登记，请写明先开工的理由" },
  "in_progress:paused": { reason: "请写明暂停的原因" },
  "delivered:in_progress": { reason: "请写明退回的原因" },
  "delivered:completed": { settlement: true },
  "pending:terminated": { reason: "请写明终止的原因", settlement: true },
  "in_progress:terminated": { reason: "请写明终止的原因", settlement: true },
  "paused:terminated": { reason: "请写明终止的原因", settlement: true },
};

/** 收款登记已经满足条件的流转，不用再写理由或款项说明：首笔款到账后开工，结清后完结。 */
export const paidTransitions: readonly string[] = ["pending:in_progress", "delivered:completed"];

export const projectTransitionSchema = versionedProject
  .extend({
    from: z.enum(keysOf(projectWorkflow)),
    to: z.enum(keysOf(projectWorkflow)),
    reason: text("原因", 500).default(""),
    settlementNote: text("款项处理说明", 500).default(""),
    /** 页面上显示款项条件已满足。只用来决定要不要填说明，服务端会重新核对 */
    isPaid: z.boolean().default(false),
  })
  .superRefine(({ from, to, reason, settlementNote, isPaid }, context) => {
    if (!canTransition(projectWorkflow, from, to)) {
      context.addIssue({ code: "custom", path: ["to"], message: "当前状态不能这样变更" });
      return;
    }
    const key = `${from}:${to}`;
    if (isPaid && paidTransitions.includes(key)) return;
    const needs = transitionNeeds[key];
    if (needs?.reason && !reason) {
      context.addIssue({ code: "custom", path: ["reason"], message: needs.reason });
    }
    if (needs?.settlement && !settlementNote) {
      context.addIssue({ code: "custom", path: ["settlementNote"], message: "请写明款项怎么处理" });
    }
  });
export type ProjectTransition = z.output<typeof projectTransitionSchema>;

export const finalReleaseSchema = projectIdSchema.extend({
  reason: requiredText("放行理由", 500),
  until: optionalDate,
});
export type FinalRelease = z.output<typeof finalReleaseSchema>;

/** 已完结、已终止的项目不再变动。 */
export const isActive = (status: ProjectStatus) => status !== "completed" && status !== "terminated";

const deliverableFields = {
  name: requiredText("成果名称", 100),
  type: z.enum(keysOf(deliverableTypes), { error: "请选择成果类型" }),
  milestoneId: optionalId,
  isRequired: z.boolean().default(true),
  /** 不填时按报价约定的次数；只有管理员能改成别的 */
  includedRevisions: revisions(0).optional(),
};
export const deliverableCreationSchema = projectIdSchema.extend(deliverableFields);
export type DeliverableCreation = z.output<typeof deliverableCreationSchema>;

export const deliverableIdSchema = z.object({ deliverableId: z.uuid() });
export const deliverableUpdateSchema = deliverableIdSchema.extend(deliverableFields);
export type DeliverableUpdate = z.output<typeof deliverableUpdateSchema>;

export const sceneOf: Record<FileKind, UploadScene> = {
  preview: "deliverablePreview",
  final: "deliverableFinal",
};

/** 申请上传成果文件。预览版和正式版的格式、大小限制不同。 */
export const deliverableUploadSchema = withUploadLimits(
  ({ kind }) => sceneOf[kind],
  z.object({
    ...uploadFileFields,
    deliverableId: z.uuid(),
    kind: z.enum(keysOf(deliverableFileKinds)),
  }),
);
export type DeliverableUpload = z.output<typeof deliverableUploadSchema>;

export const deliverableFileSchema = deliverableIdSchema.extend({ fileId: z.uuid() });

export const submissionSchema = deliverableIdSchema.extend({
  note: requiredText("版本说明", 1000),
});

/** 审核针对页面上看到的那一版。这期间提交了新版，旧版的答复会被拒绝。 */
const reviewed = deliverableIdSchema.extend({ versionId: z.uuid() });
const comments = z
  .array(text("每条意见", 1000))
  .transform((items) => items.filter(Boolean))
  .pipe(
    z
      .array(z.string())
      .min(1, "请至少写一条修改意见")
      .max(projectLimits.maxComments, `一次最多 ${projectLimits.maxComments} 条意见`),
  );

const evidence = {
  note: requiredText("确认经过", 500),
  fileIds: z.array(z.uuid()).min(1, "请上传凭证，例如签字的扫描件或聊天截图").max(10),
};

export const approvalSchema = reviewed;
export const changeRequestSchema = reviewed.extend({ comments });

/** 登记线下确认：写明经过并上传凭证，与客户本人操作区分（handoff 12.2）。 */
export const offlineReviewSchema = z.discriminatedUnion(
  "conclusion",
  [
    reviewed.extend({ conclusion: z.literal("approved"), ...evidence }),
    reviewed.extend({ conclusion: z.literal("changes_requested"), comments, ...evidence }),
  ],
  { error: "请选择客户的答复" },
);
export type OfflineReview = z.output<typeof offlineReviewSchema>;

export const commentResolutionSchema = z.object({
  commentId: z.uuid(),
  resolution: requiredText("处理说明", 1000),
});

export const revisionGrantSchema = deliverableIdSchema.extend({
  count: revisions(1),
  reason: requiredText("理由", 500),
});

export const reopenSchema = deliverableIdSchema.extend({
  reason: requiredText("原因", 500),
});

export const messageSchema = projectIdSchema.extend({
  content: requiredText("留言内容", 2000),
  /** 客户提交时忽略，一律是客户可见 */
  isInternal: z.boolean().default(false),
});
/** 员工写留言要先选给谁看，没有默认值：选错会把内部的话发给客户。 */
export const staffMessageSchema = messageSchema.omit({ isInternal: true }).extend({
  visibility: z.enum(["customer", "internal"], { error: "请选择谁能看到" }),
});

/** 操作人。staff 为项目负责人、成员和管理员。 */
export type Operator = "customer" | "staff" | "admin";

/** 成果的每种流转由谁操作（handoff 10.5）。管理员出现在客户的审核里，只用于登记线下确认。 */
export const deliverableOperators: Readonly<Record<string, readonly Operator[]>> = {
  "drafting:in_review": ["staff"],
  "in_review:approved": ["customer", "admin"],
  "in_review:changes_requested": ["customer", "admin"],
  "changes_requested:in_review": ["staff"],
  "approved:changes_requested": ["admin"],
};

export const mayChangeDeliverable = (
  from: DeliverableStatus,
  to: DeliverableStatus,
  operator: Operator,
): boolean =>
  canTransition(deliverableWorkflow, from, to) &&
  (deliverableOperators[`${from}:${to}`]?.includes(operator) ?? false);

/** 还能提几次修改。 */
export const remainingRevisions = (deliverable: {
  includedRevisions: number;
  grantedRevisions: number;
  usedRevisions: number;
}): number =>
  Math.max(0, deliverable.includedRevisions + deliverable.grantedRevisions - deliverable.usedRevisions);
