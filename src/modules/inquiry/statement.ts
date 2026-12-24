import { and, eq, gt, sql } from "drizzle-orm";
import { inquiryFollowUps } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { getWorksStatement } from "@/modules/content";
import { deny, type Actor } from "@/modules/identity";
import { notify } from "@/modules/notification";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { canHandle } from "./access";
import { lockInquiry } from "./transitions";

/** 刚发过又点了一次，多半是误点。 */
const RESEND_AFTER_SECONDS = 60;

/** 把站点设置里的作品说明标准文本发到客户邮箱，并写一条带文本版本和全文的跟进记录（R6-13）。 */
export async function sendWorksStatement(actor: Actor, inquiryId: string, ip: string): Promise<void> {
  const statement = await getWorksStatement();
  await getDb().transaction(async (tx) => {
    const inquiry = await lockInquiry(tx, actor, inquiryId);
    if (!canHandle(actor, inquiry.assigneeId)) deny(actor, "inquiry.handle");
    if (!statement) {
      throw new AppError("conflict", "作品说明还没有填写，请管理员先到“设置”里填写并保存。");
    }
    if (!inquiry.email) throw new AppError("conflict", "客户没有留邮箱，请先在询单资料里补上。");
    const [recent] = await tx
      .select({ id: inquiryFollowUps.id })
      .from(inquiryFollowUps)
      .where(
        and(
          eq(inquiryFollowUps.inquiryId, inquiryId),
          eq(inquiryFollowUps.method, "statement"),
          gt(inquiryFollowUps.createdAt, sql`now() - make_interval(secs => ${RESEND_AFTER_SECONDS})`),
        ),
      )
      .limit(1);
    if (recent) throw new AppError("conflict", "刚刚已经发送过了，请在下方跟进记录里查看。");

    const [followUp] = await tx
      .insert(inquiryFollowUps)
      .values({
        inquiryId,
        method: "statement",
        content: `已发送作品说明，文本版本 ${statement.version}`,
        createdBy: actor.userId,
        statementVersion: statement.version,
        statementText: statement.text,
      })
      .returning({ id: inquiryFollowUps.id });
    await notify(tx, {
      event: "worksStatement",
      eventKey: `inquiry:${inquiryId}:statement:${followUp!.id}`,
      params: { number: inquiry.number, summary: `文本版本 ${statement.version}`, text: statement.text },
      customer: { email: inquiry.email },
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "inquiry.statement_sent",
      objectType: "inquiry",
      objectId: inquiryId,
      changes: { version: statement.version },
      ip,
    });
  });
}
