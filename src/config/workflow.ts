/**
 * 询单、报价、项目、成果的状态与流转（handoff 第 10 章），以及文件的状态（14.2）。
 * 这里只声明“从哪可以到哪”；操作人、前置条件和连带动作由业务层的状态变更入口负责。
 */
type Workflow = Record<string, { label: string; next: readonly string[] }>;

/** 约束每个 next 都必须是同一流程中已声明的状态，写错会在类型检查时报错。 */
function defineWorkflow<const T extends Workflow>(
  workflow: T & { [K in keyof T]: { next: ReadonlyArray<keyof T> } },
): T {
  return workflow;
}

export const inquiryWorkflow = defineWorkflow({
  new: { label: "新提交", next: ["evaluating", "invalid"] },
  evaluating: { label: "评估中", next: ["awaiting_info", "quoted", "closed"] },
  awaiting_info: { label: "待补充资料", next: ["evaluating", "closed"] },
  quoted: { label: "已报价", next: ["won", "evaluating", "closed"] },
  won: { label: "已成交", next: [] },
  closed: { label: "已关闭", next: ["evaluating"] },
  invalid: { label: "无效", next: ["evaluating"] },
});

export const quoteWorkflow = defineWorkflow({
  draft: { label: "草稿", next: ["sent", "voided"] },
  sent: { label: "已发送", next: ["accepted", "rejected", "expired", "superseded"] },
  accepted: { label: "已接受", next: [] },
  rejected: { label: "已拒绝", next: ["superseded"] },
  expired: { label: "已过期", next: ["superseded"] },
  superseded: { label: "已被替代", next: [] },
  voided: { label: "作废", next: [] },
});

export const projectWorkflow = defineWorkflow({
  pending: { label: "待启动", next: ["in_progress", "terminated"] },
  in_progress: { label: "进行中", next: ["delivered", "paused", "terminated"] },
  paused: { label: "已暂停", next: ["in_progress", "terminated"] },
  delivered: { label: "已交付", next: ["completed", "in_progress"] },
  completed: { label: "已完结", next: [] },
  terminated: { label: "已终止", next: [] },
});

export const deliverableWorkflow = defineWorkflow({
  drafting: { label: "制作中", next: ["in_review"] },
  in_review: { label: "待客户审核", next: ["approved", "changes_requested"] },
  changes_requested: { label: "需修改", next: ["in_review"] },
  approved: { label: "已确认", next: ["changes_requested"] },
});

/** 发票。红冲、作废都记为已作废，再新登记一张（R8-03）。 */
export const invoiceWorkflow = defineWorkflow({
  pending: { label: "待开具", next: ["issued", "voided"] },
  issued: { label: "已开具", next: ["voided"] },
  voided: { label: "已作废", next: [] },
});

/** 被拒绝的文件只保留记录和原因，对象已删除。待清理是彻底删除前的最后一步，不能恢复。 */
export const fileWorkflow = defineWorkflow({
  pending: { label: "待上传", next: ["verifying", "discarded"] },
  verifying: { label: "校验中", next: ["available", "rejected", "discarded"] },
  available: { label: "可用", next: ["discarded"] },
  rejected: { label: "已拒绝", next: ["discarded"] },
  discarded: { label: "待清理", next: [] },
});
export type FileStatus = keyof typeof fileWorkflow;

export function canTransition<T extends Workflow>(
  workflow: T,
  from: keyof T,
  to: keyof T,
): boolean {
  return workflow[from]?.next.some((state) => state === to) ?? false;
}
