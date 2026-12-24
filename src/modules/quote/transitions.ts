import { and, eq, inArray, sql } from "drizzle-orm";
import { inquiries, quotes } from "@/db/schema";
import { recordStatusChange } from "@/modules/audit";
import type { Actor } from "@/modules/identity";
import { lockInquiry, type LockedInquiry } from "@/modules/inquiry";
import type { Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { notFound, visibleQuotes } from "./access";
import { mayTransition, type Operator, type QuoteStatus } from "./rules";

export type LockedQuote = typeof quotes.$inferSelect;

/**
 * 锁定一份报价和它的询单，供随后修改。看不到的按不存在处理。
 * 一律先锁询单、再锁报价：发新版、接受、过期同时发生时排队执行，不会互相等待。
 */
export async function lockQuote(
  tx: Transaction,
  actor: Actor,
  quoteId: string,
): Promise<{ inquiry: LockedInquiry; quote: LockedQuote }> {
  const [found] = await tx
    .select({ inquiryId: quotes.inquiryId })
    .from(quotes)
    .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
    .where(and(eq(quotes.id, quoteId), visibleQuotes(actor)));
  if (!found) throw notFound();
  const inquiry = await lockInquiry(tx, actor, found.inquiryId);
  const [quote] = await tx.select().from(quotes).where(eq(quotes.id, quoteId)).for("update");
  return { inquiry, quote: quote! };
}

type Extra = Partial<
  Pick<
    typeof quotes.$inferInsert,
    | "answerChannel"
    | "answeredBy"
    | "answerIp"
    | "answerNote"
    | "sentBy"
    | "statementVersion"
    | "statementText"
  >
> & { answeredAt?: ReturnType<typeof sql>; sentAt?: ReturnType<typeof sql>; validUntil?: ReturnType<typeof sql> };

/** 修改报价状态的唯一入口，其他地方不得直接写状态字段（handoff 10.1）。调用前必须已锁定该行。 */
export async function changeStatus(
  tx: Transaction,
  quote: Pick<LockedQuote, "id" | "status">,
  change: {
    to: QuoteStatus;
    operator: Operator;
    actorId: string | null;
    reason?: string;
    set?: Extra;
  },
): Promise<void> {
  const { to, operator, actorId, reason, set } = change;
  if (!mayTransition(quote.status, to, operator)) {
    throw new AppError("conflict", "当前状态不能这样操作，请刷新页面查看最新状态。");
  }
  await tx
    .update(quotes)
    .set({ ...set, status: to, version: sql`${quotes.version} + 1` })
    .where(eq(quotes.id, quote.id));
  await recordStatusChange(tx, {
    objectType: "quote",
    objectId: quote.id,
    from: quote.status,
    to,
    reason,
    actorId,
  });
}

/** 发出新版时，同一询单此前发过的版本都改为已被替代。 */
export async function supersedeOthers(tx: Transaction, quote: LockedQuote): Promise<void> {
  const others = await tx
    .select({ id: quotes.id, status: quotes.status })
    .from(quotes)
    .where(
      and(
        eq(quotes.inquiryId, quote.inquiryId),
        inArray(quotes.status, ["sent", "rejected", "expired"]),
      ),
    )
    .for("update");
  for (const other of others) {
    await changeStatus(tx, other, {
      to: "superseded",
      operator: "system",
      actorId: null,
      reason: `已发出第 ${quote.versionNumber} 版`,
    });
  }
}
