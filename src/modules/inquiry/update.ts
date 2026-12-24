import { and, eq, sql } from "drizzle-orm";
import { inquiries, inquiryFollowUps, inquiryServices } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { deny, type Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { canHandle, editedByOthers } from "./access";
import { isOpen, type FollowUpInput, type InquiryUpdate } from "./rules";
import { lockInquiry } from "./transitions";

const personalFields = new Set<string>(["contactName", "phone", "email", "projectName", "description"]);

/** 修改询单资料。后保存的人版本号对不上，会收到冲突提示，不会覆盖别人的修改（R6-T8）。 */
export async function updateInquiry(actor: Actor, input: InquiryUpdate, ip: string): Promise<void> {
  const { inquiryId, version, services, ...fields } = input;
  await getDb().transaction(async (tx) => {
    const inquiry = await lockInquiry(tx, actor, inquiryId);
    if (!canHandle(actor, inquiry.assigneeId)) deny(actor, "inquiry.handle");
    if (inquiry.version !== version) throw editedByOthers();
    const [before] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
    const beforeServices = await tx
      .select({ serviceType: inquiryServices.serviceType })
      .from(inquiryServices)
      .where(eq(inquiryServices.inquiryId, inquiryId));

    await tx
      .update(inquiries)
      .set({ ...fields, version: sql`${inquiries.version} + 1` })
      .where(and(eq(inquiries.id, inquiryId), eq(inquiries.version, version)));
    await tx.delete(inquiryServices).where(eq(inquiryServices.inquiryId, inquiryId));
    await tx.insert(inquiryServices).values(services.map((serviceType) => ({ inquiryId, serviceType })));

    // 审计只记改了哪些项和前后的值。能认出人的内容只记改过：审计日志不能修改，去除个人信息时清不掉
    const changes: Record<string, unknown> = {};
    for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
      if (before![key] !== fields[key]) {
        changes[key] = personalFields.has(key) ? "已修改" : { from: before![key], to: fields[key] };
      }
    }
    const previous = beforeServices.map(({ serviceType }) => serviceType).sort();
    if (previous.join() !== [...services].sort().join()) changes.services = { from: previous, to: services };
    if (Object.keys(changes).length === 0) return;
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "inquiry.updated",
      objectType: "inquiry",
      objectId: inquiryId,
      changes,
      ip,
    });
  });
}

/** 写跟进记录，只有工作室内部能看到。同时更新下次跟进日期，留空表示不用再提醒。 */
export async function addFollowUp(actor: Actor, input: FollowUpInput): Promise<void> {
  const { inquiryId, method, content, nextFollowUpOn } = input;
  await getDb().transaction(async (tx) => {
    const inquiry = await lockInquiry(tx, actor, inquiryId);
    if (!canHandle(actor, inquiry.assigneeId)) deny(actor, "inquiry.handle");
    if (nextFollowUpOn && !isOpen(inquiry.status)) {
      throw new AppError("conflict", "这条询单已经结束，不能再约定下次跟进。请先重新打开。");
    }
    await tx
      .insert(inquiryFollowUps)
      .values({ inquiryId, method, content, nextFollowUpOn, createdBy: actor.userId });
    await tx.update(inquiries).set({ nextFollowUpOn }).where(eq(inquiries.id, inquiryId));
  });
}
