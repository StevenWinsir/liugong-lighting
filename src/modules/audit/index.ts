import { auditLogs, statusHistory } from "@/db/schema";
import type { Transaction } from "@/server/db";
import { redact } from "@/server/redact";

/** 动作一律用“对象.动作”命名，发布后不可改名。 */
export type AuditAction =
  | "member.created"
  | "member.disabled"
  | "member.restored"
  | "member.password_link_sent"
  | "member.two_factor_reset"
  | "staff.signed_in"
  | "staff.password_set"
  | "staff.two_factor_enabled"
  | "customer.email_changed"
  | "customer.profile_updated"
  | "file.deleted"
  | "job.retried"
  | "delivery.resent"
  | "work.imported"
  | "work.created"
  | "work.updated"
  | "work.scored"
  | "work.published"
  | "work.unpublished"
  | "service.updated"
  | "faq.created"
  | "faq.updated"
  | "faq.deleted"
  | "settings.updated"
  | "inquiry.created"
  | "inquiry.updated"
  | "inquiry.assigned"
  | "inquiry.statement_sent"
  | "inquiry.attachment_removed"
  | "quote.saved"
  | "quote.sent"
  | "quote.voided"
  | "quote.accepted"
  | "quote.rejected"
  | "quote.offline_answered"
  | "project.created"
  | "project.updated"
  | "project.status_changed"
  | "project.member_set"
  | "project.member_removed"
  | "project.milestone_saved"
  | "project.milestone_removed"
  | "deliverable.created"
  | "deliverable.updated"
  | "deliverable.deleted"
  | "deliverable.submitted"
  | "deliverable.approved"
  | "deliverable.changes_requested"
  | "deliverable.offline_reviewed"
  | "deliverable.revisions_granted"
  | "deliverable.reopened"
  | "contract.created"
  | "contract.updated"
  | "contract.file_removed"
  | "payment.recorded"
  | "payment.reversed"
  | "invoice.profile_updated"
  | "invoice.created"
  | "invoice.issued"
  | "invoice.voided"
  | "project.final_released"
  | "project.release_revoked"
  | "report.exported"
  | "customer.data_exported"
  | "customer.account_closed"
  | "inquiry.anonymized";

export type AuditEntry = {
  /** 操作人；命令行脚本等系统操作传 null */
  actorId: string | null;
  action: AuditAction;
  objectType:
    | "user"
    | "customer_profile"
    | "file"
    | "job"
    | "notification_delivery"
    | "work"
    | "inquiry"
    | "quote"
    | "project"
    | "deliverable"
    | "service"
    | "faq"
    | "site_settings"
    | "report";
  /** 站点设置没有编号，写分组名；导出没有编号，写导出的种类 */
  objectId: string;
  /** 变更摘要。写入前自动遮盖手机号、邮箱，并隐藏密码、令牌类字段 */
  changes?: Record<string, unknown>;
  ip?: string;
};

/** 写审计日志。只接受事务对象，保证与业务改动一起成功或一起失败。 */
export async function recordAudit(tx: Transaction, entry: AuditEntry): Promise<void> {
  await tx.insert(auditLogs).values({
    ...entry,
    changes: entry.changes ? redact(entry.changes) : null,
  });
}

export type StatusChange = {
  objectType: "inquiry" | "quote" | "project" | "deliverable";
  objectId: string;
  /** 新建时为 null */
  from: string | null;
  to: string;
  reason?: string;
  actorId: string | null;
};

/** 写状态历史。必须与状态变更在同一事务内调用。 */
export async function recordStatusChange(tx: Transaction, change: StatusChange): Promise<void> {
  await tx.insert(statusHistory).values({
    objectType: change.objectType,
    objectId: change.objectId,
    fromStatus: change.from,
    toStatus: change.to,
    reason: change.reason,
    actorId: change.actorId,
  });
}
export { auditActionLabels, auditObjectLabels } from "./labels";
