import { and, count, eq, gt, sql } from "drizzle-orm";
import { portalInquiryHref } from "@/config/routes";
import { inquiries, inquiryAttachments } from "@/db/schema";
import { recordAudit, recordStatusChange } from "@/modules/audit";
import { deny, isActiveStaff, type Actor } from "@/modules/identity";
import { notify } from "@/modules/notification";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { canHandle, editedByOthers, notFound, operatorsOf, visibleInquiries } from "./access";
import { notifyAssignee } from "./notices";
import {
  isOpen,
  mayTransition,
  reasonsFor,
  type InquiryStatus,
  type Operator,
  type TransitionInput,
} from "./rules";

/** 锁定一条询单，供随后修改。看不到的按不存在处理。 */
export async function lockInquiry(tx: Transaction, actor: Actor, inquiryId: string) {
  const [row] = await tx
    .select({
      id: inquiries.id,
      number: inquiries.number,
      status: inquiries.status,
      statusChangedAt: inquiries.statusChangedAt,
      version: inquiries.version,
      assigneeId: inquiries.assigneeId,
      customerId: inquiries.customerId,
      email: inquiries.email,
      anonymizedAt: inquiries.anonymizedAt,
    })
    .from(inquiries)
    .where(and(eq(inquiries.id, inquiryId), visibleInquiries(actor)))
    .for("update");
  if (!row) throw notFound();
  // 联系方式和说明已经清空，重新打开或补填都没有意义
  if (row.anonymizedAt) throw new AppError("conflict", "这条询单已去除个人信息，只能查看，不能再修改。");
  return row;
}
export type LockedInquiry = Awaited<ReturnType<typeof lockInquiry>>;

/**
 * 修改询单状态的唯一入口，其他地方不得直接写状态字段（handoff 10.1）。
 * 调用前必须已锁定该行。写入状态、版本号和历史。
 */
export async function changeStatus(
  tx: Transaction,
  inquiry: Pick<LockedInquiry, "id" | "status">,
  change: {
    to: InquiryStatus;
    operators: readonly Operator[];
    actorId: string | null;
    reason?: string;
    missingInfo?: string | null;
    closeReason?: string | null;
    assigneeId?: string;
  },
): Promise<void> {
  const { to, operators, actorId, reason, assigneeId } = change;
  if (!mayTransition(inquiry.status, to, operators)) {
    throw new AppError("conflict", "当前状态不能这样变更，请刷新页面查看最新状态。");
  }
  await tx
    .update(inquiries)
    .set({
      status: to,
      statusChangedAt: sql`now()`,
      missingInfo: change.missingInfo ?? null,
      closeReason: change.closeReason ?? null,
      version: sql`${inquiries.version} + 1`,
      ...(assigneeId && { assigneeId }),
      // 已结束的询单不再提醒跟进
      ...(!isOpen(to) && { nextFollowUpOn: null }),
    })
    .where(eq(inquiries.id, inquiry.id));
  await recordStatusChange(tx, {
    objectType: "inquiry",
    objectId: inquiry.id,
    from: inquiry.status,
    to,
    reason,
    actorId,
  });
}

/**
 * 报价流程带动的变更：发出报价后为已报价，接受后为已成交（handoff 10.2）。
 * 由 quote 模块在自己的事务里调用，调用前必须已用 lockInquiry 锁定。
 */
export async function advanceInquiry(
  tx: Transaction,
  inquiry: LockedInquiry,
  { to, reason, actorId }: { to: "quoted" | "won"; reason: string; actorId: string },
): Promise<void> {
  await changeStatus(tx, inquiry, { to, operators: ["system"], actorId, reason });
}

/** 工作室成员变更状态。规则见 rules 的 transitionOperators。 */
export async function transitionInquiry(actor: Actor, input: TransitionInput): Promise<void> {
  // 客户只能通过补充资料改变状态，见 supplementInquiry
  if (actor.role === "customer") deny(actor, "inquiry.handle");
  await getDb().transaction(async (tx) => {
    const inquiry = await lockInquiry(tx, actor, input.inquiryId);
    if (inquiry.version !== input.version || inquiry.status !== input.from) throw editedByOthers();
    const { to, missingInfo, note } = input;
    const reasons = reasonsFor(inquiry.status, to);
    const reason = reasons
      ? [reasons[input.reason], note].filter(Boolean).join("：")
      : [to === "awaiting_info" ? missingInfo : "", note].filter(Boolean).join("；");
    const assigneeId = input.assigneeId ?? inquiry.assigneeId;
    if (to === "evaluating") {
      if (!assigneeId || !(await isActiveStaff(tx, assigneeId))) {
        throw new AppError("invalid_input", "请选择负责人。");
      }
    }
    await changeStatus(tx, inquiry, {
      to,
      operators: operatorsOf(actor, inquiry.assigneeId),
      actorId: actor.userId,
      reason: reason || undefined,
      missingInfo: to === "awaiting_info" ? missingInfo : null,
      closeReason: to === "closed" || to === "invalid" ? input.reason : null,
      ...(to === "evaluating" && assigneeId && { assigneeId }),
    });

    if (to === "evaluating" && assigneeId && assigneeId !== inquiry.assigneeId && assigneeId !== actor.userId) {
      await notifyAssignee(tx, { ...inquiry, assigneeId }, assignedNotice(inquiry.version + 1));
    }
    const recipient = inquiry.customerId
      ? { userId: inquiry.customerId }
      : inquiry.email
        ? { email: inquiry.email }
        : undefined;
    if (to === "awaiting_info" && recipient) {
      await notify(tx, {
        event: "inquiryNeedsInfo",
        eventKey: `inquiry:${inquiry.id}:needs-info:${inquiry.version + 1}`,
        // 邮箱没有验证过时，信里不写具体内容，登录后才能看到（handoff 13.3）
        params: {
          number: inquiry.number,
          summary: inquiry.customerId ? missingInfo : "需要补充的内容，请登录后查看。",
        },
        customer: recipient,
        href: { customer: portalInquiryHref(inquiry.id) },
      });
    }
  });
}

const assignedNotice = (version: number) => ({
  event: "inquiryAssigned" as const,
  key: `assigned:${version}`,
  summary: "请查看需求并安排跟进。",
});

/** 更换负责人：当前负责人或管理员。新提交的询单在转为评估中时指定。 */
export async function assignInquiry(
  actor: Actor,
  { inquiryId, version, assigneeId }: { inquiryId: string; version: number; assigneeId: string },
  ip: string,
): Promise<void> {
  await getDb().transaction(async (tx) => {
    const inquiry = await lockInquiry(tx, actor, inquiryId);
    if (!canHandle(actor, inquiry.assigneeId)) deny(actor, "inquiry.handle");
    if (inquiry.version !== version) throw editedByOthers();
    if (inquiry.status === "new" || !isOpen(inquiry.status)) {
      throw new AppError("conflict", "只有处理中的询单可以更换负责人。");
    }
    if (inquiry.assigneeId === assigneeId) return;
    if (!(await isActiveStaff(tx, assigneeId))) throw new AppError("invalid_input", "请选择负责人。");
    await tx
      .update(inquiries)
      .set({ assigneeId, version: sql`${inquiries.version} + 1` })
      .where(eq(inquiries.id, inquiryId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "inquiry.assigned",
      objectType: "inquiry",
      objectId: inquiryId,
      changes: { from: inquiry.assigneeId, to: assigneeId },
      ip,
    });
    if (assigneeId !== actor.userId) {
      await notifyAssignee(tx, { ...inquiry, assigneeId }, assignedNotice(version + 1));
    }
  });
}

/** 客户补充资料：写了说明或传了附件后，自动转回评估中并提醒负责人（10.2）。 */
export async function supplementInquiry(
  actor: Actor,
  { inquiryId, message }: { inquiryId: string; message: string },
): Promise<void> {
  if (actor.role !== "customer") deny(actor, "inquiry.submit");
  await getDb().transaction(async (tx) => {
    const inquiry = await lockInquiry(tx, actor, inquiryId);
    if (inquiry.status !== "awaiting_info") {
      throw new AppError("conflict", "这条需求已经在处理中，不需要再提交。可以刷新页面查看最新进度。");
    }
    const [added] = await tx
      .select({ total: count() })
      .from(inquiryAttachments)
      .where(
        and(
          eq(inquiryAttachments.inquiryId, inquiryId),
          gt(inquiryAttachments.createdAt, inquiry.statusChangedAt),
        ),
      );
    if (!message && added!.total === 0) {
      throw new AppError("invalid_input", "请先上传资料，或写一句说明，再提交。");
    }
    const summary = [message, added!.total > 0 ? `新增 ${added!.total} 个附件` : ""].filter(Boolean).join("；");
    await changeStatus(tx, inquiry, {
      to: "evaluating",
      operators: ["customer"],
      actorId: actor.userId,
      reason: `客户补充：${summary}`,
    });
    await notifyAssignee(tx, inquiry, {
      event: "inquirySupplemented",
      key: `supplemented:${inquiry.version + 1}`,
      summary: added!.total > 0 ? `新增 ${added!.total} 个附件，状态已回到评估中。` : "状态已回到评估中。",
    });
  });
}

