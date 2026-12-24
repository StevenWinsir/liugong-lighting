import { and, asc, eq, sql } from "drizzle-orm";
import { quoteLimits } from "@/config/limits";
import { inquiries, quotes } from "@/db/schema";
import { today } from "@/server/dates";
import { getDb } from "@/server/db";
import { getLogger } from "@/server/logger";
import { notifyQuote } from "./notices";
import { changeStatus } from "./transitions";

/** 一次最多处理多少份，防止数据异常时刷屏。没处理完的下一次继续。 */
const BATCH = 500;

/** 每小时把过了有效期的报价改为已过期（handoff 10.3）。可以重复执行。 */
export async function expireQuotes(): Promise<void> {
  const db = getDb();
  const due = await db
    .select({ id: quotes.id, inquiryId: quotes.inquiryId })
    .from(quotes)
    .where(and(eq(quotes.status, "sent"), sql`${quotes.validUntil} < ${today}`))
    .orderBy(asc(quotes.validUntil))
    .limit(BATCH);
  let expired = 0;
  for (const { id, inquiryId } of due) {
    await db.transaction(async (tx) => {
      // 与 lockQuote 相同的顺序：先询单、后报价
      const [inquiry] = await tx
        .select()
        .from(inquiries)
        .where(eq(inquiries.id, inquiryId))
        .for("update");
      const [quote] = await tx.select().from(quotes).where(eq(quotes.id, id)).for("update");
      // 等锁期间客户可能刚好接受，或已发出新版
      if (quote?.status !== "sent") return;
      await changeStatus(tx, quote, { to: "expired", operator: "system", actorId: null });
      await notifyQuote(
        tx,
        { quote, inquiry: inquiry! },
        {
          event: "quoteReminder",
          key: "expired",
          summary: `第 ${quote.versionNumber} 版到 ${quote.validUntil} 没有答复，已经过期。请联系客户，需要时新建版本。`,
          only: "staff",
        },
      );
      expired += 1;
    });
  }
  getLogger().info({ expired }, "报价过期检查完成");
}

/** 每天早上提醒快到期、还没答复的报价。同一份只提醒一次（R7-12）。 */
export async function remindQuotes(): Promise<void> {
  const reminded = await getDb().transaction(async (tx) => {
    const rows = await tx
      .select({
        id: quotes.id,
        number: quotes.number,
        validUntil: quotes.validUntil,
        assigneeId: inquiries.assigneeId,
        customerId: inquiries.customerId,
        email: inquiries.email,
      })
      .from(quotes)
      .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
      .where(
        and(
          eq(quotes.status, "sent"),
          eq(inquiries.status, "quoted"),
          sql`${quotes.validUntil} between ${today} and ${today} + ${quoteLimits.expiringReminderDays}::int`,
        ),
      )
      .orderBy(asc(quotes.validUntil))
      .limit(BATCH);
    for (const row of rows) {
      await notifyQuote(
        tx,
        { quote: row, inquiry: row },
        {
          event: "quoteReminder",
          key: "expiring",
          summary: `有效期到 ${row.validUntil}，过期后需要重新报价。`,
        },
      );
    }
    return rows.length;
  });
  getLogger().info({ quotes: reminded }, "报价到期提醒完成");
}
