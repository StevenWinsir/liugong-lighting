import { and, eq, exists, gt, inArray, sql } from "drizzle-orm";
import { inquiryLimits } from "@/config/limits";
import { inquiries, inquiryAttachments } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { createOwnedUpload, discardFile, removeUpload, type PermitHolder, type Uploader, type UploadTicket } from "@/modules/file";
import { authorize, deny, type Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { canHandle, notFound, visibleInquiries } from "./access";
import { readPermit } from "./permit";
import { isOpen, openStatuses, type AttachmentUpload } from "./rules";
import { lockInquiry } from "./transitions";

/** 用上传许可换取上传人身份。许可无效时返回 null。 */
export async function permitHolderOf(token: string | undefined): Promise<PermitHolder | null> {
  const permitted = await readPermit(token);
  return permitted && { permit: { ownerType: "inquiry", ownerId: permitted.inquiryId } };
}

/** 能不能给这条询单加附件：许可绑定的那一条、客户自己的，或由负责人、管理员代传。 */
async function assertMayAttach(uploader: Uploader, inquiryId: string): Promise<void> {
  let condition;
  if ("permit" in uploader) {
    if (uploader.permit.ownerId !== inquiryId) throw notFound();
    condition = eq(inquiries.id, inquiryId);
  } else {
    condition = and(eq(inquiries.id, inquiryId), visibleInquiries(uploader));
  }
  const [inquiry] = await getDb()
    .select({ status: inquiries.status, assigneeId: inquiries.assigneeId })
    .from(inquiries)
    .where(condition);
  if (!inquiry) throw notFound();
  if (!("permit" in uploader) && uploader.role !== "customer" && !canHandle(uploader, inquiry.assigneeId)) {
    deny(uploader, "inquiry.handle");
  }
  if (!isOpen(inquiry.status)) {
    throw new AppError("conflict", "这条需求已经结束，不能再添加附件。需要继续时请与我们联系。");
  }
}

/** 申请给询单上传附件。文件登记时就记到询单上，关闭页面后重新选同一文件可以接着传。 */
export async function createAttachmentUpload(
  uploader: Uploader,
  { inquiryId, category, name, size, modifiedAt }: AttachmentUpload,
): Promise<UploadTicket> {
  await assertMayAttach(uploader, inquiryId);
  return createOwnedUpload(
    uploader,
    {
      scene: "inquiryAttachment",
      owner: { type: "inquiry", id: inquiryId },
      async onRegistered(tx, fileId) {
        await tx
          .insert(inquiryAttachments)
          .values({ inquiryId, fileId, category })
          .onConflictDoUpdate({ target: inquiryAttachments.fileId, set: { category } });
      },
    },
    { name, size, modifiedAt },
  );
}

/**
 * 上传人撤回刚传错的文件：上传后 24 小时内，且询单还没有结束。更早的可能已经用来评估报价，只能由管理员移除。
 * 登记要一并删除，否则清理任务会认为文件还在使用。
 */
export const withdrawUpload = (uploader: Uploader, fileId: string): Promise<void> =>
  removeUpload(uploader, fileId, async (tx) => {
    const removed = await tx
      .delete(inquiryAttachments)
      .where(
        and(
          eq(inquiryAttachments.fileId, fileId),
          gt(inquiryAttachments.createdAt, sql`now() - make_interval(hours => ${inquiryLimits.uploadPermitHours})`),
          exists(
            tx
              .select({ one: sql`1` })
              .from(inquiries)
              .where(
                and(
                  eq(inquiries.id, inquiryAttachments.inquiryId),
                  inArray(inquiries.status, [...openStatuses]),
                ),
              ),
          ),
        ),
      )
      .returning({ id: inquiryAttachments.id });
    return removed.length > 0;
  });

/** 管理员移除不该留的附件，例如传错的或来历不明的。 */
export async function removeAttachment(
  actor: Actor,
  { inquiryId, fileId }: { inquiryId: string; fileId: string },
  ip: string,
): Promise<void> {
  authorize(actor, "content.manage");
  await getDb().transaction(async (tx) => {
    await lockInquiry(tx, actor, inquiryId);
    const [removed] = await tx
      .delete(inquiryAttachments)
      .where(and(eq(inquiryAttachments.inquiryId, inquiryId), eq(inquiryAttachments.fileId, fileId)))
      .returning({ category: inquiryAttachments.category });
    if (!removed) throw notFound();
    await discardFile(tx, fileId);
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "inquiry.attachment_removed",
      objectType: "inquiry",
      objectId: inquiryId,
      changes: { fileId, category: removed.category },
      ip,
    });
  });
}
