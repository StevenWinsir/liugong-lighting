import { asc, eq, sql } from "drizzle-orm";
import { quoteItems } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { getWorksStatement } from "@/modules/content";
import { authorize, type Actor } from "@/modules/identity";
import { advanceInquiry } from "@/modules/inquiry";
import { today } from "@/server/dates";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { enqueue } from "@/server/jobs";
import { editedByOthers } from "./access";
import { notifyQuote } from "./notices";
import { changeStatus, lockQuote, supersedeOthers } from "./transitions";

/** 发送前还缺什么。全部列出来，不让人改一处、点一次。 */
export function missingBeforeSend(quote: {
  taxRate: number | null;
  total: number;
  schedule: string;
  items: ReadonlyArray<{ name: string; unitPrice: number }>;
}): string[] {
  const free = quote.items.filter(({ unitPrice }) => unitPrice === 0).map(({ name }) => name);
  return [
    quote.items.length === 0 && "至少填写一项明细",
    quote.taxRate === null && "填写税率，不含税时填 0",
    quote.total <= 0 && "总额要大于 0",
    !quote.schedule && "写明时间安排",
    // 单价漏填很容易看不出来；确实赠送的，用“优惠”体现
    free.length > 0 && quote.total > 0 && `给“${free.join("”“")}”填写单价，赠送的请计入优惠`,
  ].filter((text) => typeof text === "string");
}

/**
 * 发送报价：附上作品说明、锁定内容、替代旧版、询单转为已报价、生成 PDF、通知客户（handoff 10.3）。
 * 作品说明没有填写时不能发送（9.2、R7-T14）。
 */
export async function sendQuote(
  actor: Actor,
  { quoteId, version }: { quoteId: string; version: number },
  ip: string,
): Promise<void> {
  authorize(actor, "quote.send");
  const statement = await getWorksStatement();
  await getDb().transaction(async (tx) => {
    const { inquiry, quote } = await lockQuote(tx, actor, quoteId);
    if (quote.status !== "draft") throw new AppError("conflict", "这份报价已经发送过了。");
    if (quote.version !== version) throw editedByOthers();
    if (!statement) {
      throw new AppError(
        "conflict",
        "作品说明还没有填写。报价单必须附上作品说明，请管理员先到“设置”里填写并保存，再来发送。",
      );
    }
    const items = await tx
      .select({ name: quoteItems.name, unitPrice: quoteItems.unitPrice })
      .from(quoteItems)
      .where(eq(quoteItems.quoteId, quoteId))
      .orderBy(asc(quoteItems.position));
    const missing = missingBeforeSend({ ...quote, items });
    if (missing.length > 0) throw new AppError("conflict", `还不能发送，请先${missing.join("；")}。`);
    if (inquiry.status === "awaiting_info") {
      throw new AppError("conflict", "询单还在等客户补充资料，请先把询单转回评估中，再发送报价。");
    }
    if (inquiry.status !== "evaluating" && inquiry.status !== "quoted") {
      throw new AppError("conflict", "这条询单已经结束，不能再发送报价。");
    }

    await supersedeOthers(tx, quote);
    await changeStatus(tx, quote, {
      to: "sent",
      operator: "admin",
      actorId: actor.userId,
      set: {
        sentBy: actor.userId,
        sentAt: sql`now()`,
        validUntil: sql`${today} + ${quote.validDays}::int`,
        statementText: statement.text,
        statementVersion: statement.version,
      },
    });
    const label = `${quote.number} 第 ${quote.versionNumber} 版`;
    if (inquiry.status === "evaluating") {
      await advanceInquiry(tx, inquiry, {
        to: "quoted",
        reason: `已发送报价 ${label}`,
        actorId: actor.userId,
      });
    }
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "quote.sent",
      objectType: "quote",
      objectId: quoteId,
      changes: {
        versionNumber: quote.versionNumber,
        total: quote.total,
        statementVersion: statement.version,
      },
      ip,
    });
    await enqueue(tx, "quotePdf", { quoteId });
    await notifyQuote(
      tx,
      { quote, inquiry },
      {
        event: "quoteReceived",
        key: "sent",
        summary:
          quote.versionNumber > 1
            ? `第 ${quote.versionNumber} 版，替代之前的版本。有效期 ${quote.validDays} 天。`
            : `有效期 ${quote.validDays} 天，请在到期前答复。`,
        only: "customer",
      },
    );
  });
}
