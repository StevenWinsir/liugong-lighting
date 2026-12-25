import { and, eq, isNotNull, isNull, like, ne, or, sql } from "drizzle-orm";
import { anonymizedText, businessDefaults } from "@/config/business";
import { inquiries, inquiryAttachments, inquiryFollowUps, statusHistory } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { discardFile } from "@/modules/file";
import { getDb, type Transaction } from "@/server/db";
import { redactText } from "@/server/redact";
import { isOpen } from "./rules";
import { changeStatus } from "./transitions";

/** 客户名下的询单，以及用他的邮箱提交、还没归并的（13.3）。 */
export async function listInquiriesToForget(tx: Transaction, customer: { userId: string; email: string }) {
  const rows = await tx
    .select({ id: inquiries.id })
    .from(inquiries)
    .where(
      and(
        isNull(inquiries.anonymizedAt),
        or(
          eq(inquiries.customerId, customer.userId),
          and(isNull(inquiries.customerId), eq(inquiries.email, customer.email)),
        ),
      ),
    )
    .orderBy(inquiries.id);
  return rows.map(({ id }) => id);
}

/** 没有成交，并且超过保留期没有任何进展的询单（D8）。一次取一批，没处理完的第二天继续。 */
export async function listExpiredInquiries(limit: number): Promise<string[]> {
  const rows = await getDb()
    .select({ id: inquiries.id })
    .from(inquiries)
    .where(
      and(
        isNull(inquiries.anonymizedAt),
        ne(inquiries.status, "won"),
        sql`greatest(${inquiries.statusChangedAt}, (
          select max(f.created_at) from inquiry_follow_ups f where f.inquiry_id = ${inquiries}.id
        )) < now() - make_interval(months => ${businessDefaults.lostInquiryRetentionMonths})`,
      ),
    )
    .orderBy(inquiries.statusChangedAt)
    .limit(limit);
  return rows.map(({ id }) => id);
}

/**
 * 去除一条询单里的个人信息，留下建筑类型、城市、状态等不能认出人的内容，供统计使用。
 * 没有成交的：联系方式、项目名称、说明、跟进内容和附件全部清掉，还没结束的随之关闭。
 * 已经成交的：属于合同业务的原始资料，说明和附件保留，只清联系方式。
 * 必须在报价之前处理：先锁询单、后锁报价。返回是否真的处理了。
 */
export async function anonymizeInquiry(
  tx: Transaction,
  inquiryId: string,
  { actorId, reason }: { actorId: string | null; reason: string },
): Promise<boolean> {
  const [inquiry] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId)).for("update");
  if (!inquiry || inquiry.anonymizedAt) return false;
  const isWon = inquiry.status === "won";
  if (isOpen(inquiry.status)) {
    await changeStatus(tx, inquiry, {
      to: inquiry.status === "new" ? "invalid" : "closed",
      operators: ["staff", "admin"],
      actorId,
      reason,
      closeReason: "other",
    });
  }
  await tx
    .update(inquiries)
    .set({
      contactName: anonymizedText,
      phone: "",
      email: null,
      // 只剩哈希也能拿已知的邮箱去比对，一并清掉
      contentHash: "",
      sourcePage: null,
      nextFollowUpOn: null,
      projectName: isWon ? inquiry.projectName : null,
      description: isWon ? redactText(inquiry.description) : "",
      missingInfo: null,
      anonymizedAt: sql`now()`,
      version: sql`${inquiries.version} + 1`,
    })
    .where(eq(inquiries.id, inquiryId));
  // 发送作品说明的记录不含个人信息，保留作证明（R6-13）
  await tx
    .update(inquiryFollowUps)
    .set({ content: anonymizedText })
    .where(and(eq(inquiryFollowUps.inquiryId, inquiryId), ne(inquiryFollowUps.method, "statement")));
  await tx
    .update(statusHistory)
    .set({ reason: anonymizedText })
    .where(
      and(
        eq(statusHistory.objectType, "inquiry"),
        eq(statusHistory.objectId, inquiryId),
        isNotNull(statusHistory.reason),
        ne(statusHistory.reason, reason),
        isWon ? like(statusHistory.reason, "客户补充：%") : undefined,
      ),
    );
  if (!isWon) {
    const attachments = await tx
      .delete(inquiryAttachments)
      .where(eq(inquiryAttachments.inquiryId, inquiryId))
      .returning({ fileId: inquiryAttachments.fileId });
    for (const { fileId } of attachments) await discardFile(tx, fileId);
  }
  await recordAudit(tx, {
    actorId,
    action: "inquiry.anonymized",
    objectType: "inquiry",
    objectId: inquiryId,
    changes: { reason },
  });
  return true;
}

/** 客户自己填写的询单内容，供导出个人信息副本使用。不含内部内容。 */
export const inquiriesOfCustomer = (customerId: string) =>
  getDb()
    .select({
      number: inquiries.number,
      createdAt: inquiries.createdAt,
      contactName: inquiries.contactName,
      phone: inquiries.phone,
      email: inquiries.email,
      projectName: inquiries.projectName,
      city: inquiries.city,
      description: inquiries.description,
    })
    .from(inquiries)
    .where(and(eq(inquiries.customerId, customerId), isNull(inquiries.deletedAt), isNull(inquiries.anonymizedAt)))
    .orderBy(inquiries.createdAt);
