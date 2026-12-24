import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { site } from "@/config/site";
import { quoteItems, quotes } from "@/db/schema";
import { getSiteSettings } from "@/modules/content";
import { discardFile, storeGeneratedFile } from "@/modules/file";
import { getDb } from "@/server/db";
import { getLogger } from "@/server/logger";
import { parseDecimal } from "./calculate";

/** 可以重复执行：已经生成过的直接返回，同一版报价的 PDF 不会变。 */
export async function generateQuotePdf(quoteId: string): Promise<void> {
  const db = getDb();
  const [quote] = await db
    .select({
      content: quotes,
      sentOn: sql<string | null>`to_char(${quotes.sentAt} at time zone ${site.timeZone}, 'YYYY-MM-DD')`,
    })
    .from(quotes)
    .where(eq(quotes.id, quoteId));
  if (!quote?.sentOn || quote.content.pdfFileId) return;
  const { content, sentOn } = quote;
  const [items, { contact }] = await Promise.all([
    db.select().from(quoteItems).where(eq(quoteItems.quoteId, quoteId)).orderBy(asc(quoteItems.position)),
    getSiteSettings(),
  ]);
  // 排版库只在 Worker 生成时用到，用时才加载，不增加网站进程的内存
  const { renderQuotePdf } = await import("./pdf");
  const body = await renderQuotePdf({
    ...content,
    sentOn,
    validUntil: content.validUntil!,
    statementText: content.statementText!,
    items: items.map((item) => ({ ...item, quantity: parseDecimal(item.quantity, 2)! })),
    contact: { phone: contact.phone, address: contact.address },
  });
  const fileId = await storeGeneratedFile({
    scene: "quotePdf",
    owner: { type: "quote", id: quoteId },
    name: `报价单-${content.number}-第${content.versionNumber}版.pdf`,
    body,
  });
  await db.transaction(async (tx) => {
    const attached = await tx
      .update(quotes)
      .set({ pdfFileId: fileId })
      .where(and(eq(quotes.id, quoteId), isNull(quotes.pdfFileId)))
      .returning({ id: quotes.id });
    // 另一个进程刚好先生成了
    if (attached.length === 0) await discardFile(tx, fileId);
  });
  getLogger().info({ quoteId, bytes: body.length }, "报价单 PDF 已生成");
}
