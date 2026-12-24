import { and, asc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { anonymizedText } from "@/config/business";
import { quotes, statusHistory } from "@/db/schema";
import { discardFile } from "@/modules/file";
import type { Transaction } from "@/server/db";
import { changeStatus } from "./transitions";

/**
 * 去除一条询单名下没有成交的报价里的个人信息，金额和明细保留供统计。还在等答复的随之过期。
 * 已经接受的报价是合同的一部分，依法保存，不处理。调用前必须已锁定询单。
 */
export async function anonymizeQuotes(tx: Transaction, inquiryId: string, actorId: string | null): Promise<void> {
  const rows = await tx
    .select()
    .from(quotes)
    .where(and(eq(quotes.inquiryId, inquiryId), ne(quotes.status, "accepted")))
    .orderBy(asc(quotes.id))
    .for("update");
  if (rows.length === 0) return;
  for (const quote of rows) {
    if (quote.status === "sent") {
      await changeStatus(tx, quote, { to: "expired", operator: "system", actorId });
    }
    await tx
      .update(quotes)
      .set({ recipient: anonymizedText, title: anonymizedText, answerNote: null, internalNote: "", pdfFileId: null })
      .where(eq(quotes.id, quote.id));
    if (quote.pdfFileId) await discardFile(tx, quote.pdfFileId);
  }
  // 拒绝报价时客户写的原因
  await tx
    .update(statusHistory)
    .set({ reason: anonymizedText })
    .where(
      and(
        eq(statusHistory.objectType, "quote"),
        inArray(statusHistory.objectId, rows.map(({ id }) => id)),
        isNotNull(statusHistory.reason),
        ne(statusHistory.reason, anonymizedText),
      ),
    );
}
