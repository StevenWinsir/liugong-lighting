import { and, asc, desc, eq, max, ne, sql } from "drizzle-orm";
import { buildingTypes, businessDefaults, documentPrefixes, serviceTypes } from "@/config/business";
import { inquiries, inquiryServices, quoteItems, quotes } from "@/db/schema";
import { recordAudit, recordStatusChange } from "@/modules/audit";
import { authorize, type Actor } from "@/modules/identity";
import { lockInquiry } from "@/modules/inquiry";
import { getDb, type Transaction } from "@/server/db";
import { nextDocumentNumber } from "@/server/document-number";
import { AppError } from "@/server/errors";
import { editedByOthers } from "./access";
import { calculateTotals, formatDecimal, itemAmount, parseDecimal, splitPayments } from "./calculate";
import type { QuoteDraft } from "./rules";
import { changeStatus, lockQuote } from "./transitions";

type ItemInput = QuoteDraft["items"][number];
type Content = Omit<QuoteDraft, "quoteId" | "version">;

/** 按明细算出要写入的金额。所有写入报价金额的地方都经过这里，不接受现成的合计。 */
function amountsOf({ items, discount, taxRate, paymentMilestones }: Pick<Content, "items" | "discount" | "taxRate" | "paymentMilestones">) {
  const totals = calculateTotals({ items, discount, taxRate });
  return { ...totals, paymentMilestones: splitPayments(totals.total, paymentMilestones) };
}

async function writeItems(tx: Transaction, quoteId: string, items: readonly ItemInput[]): Promise<void> {
  await tx.insert(quoteItems).values(
    items.map((item, index) => ({
      ...item,
      quoteId,
      position: index + 1,
      quantity: formatDecimal(item.quantity, 2),
      amount: itemAmount(item),
    })),
  );
}

/** 从询单带入：项目名称、客户名称，每项所需服务一行明细（R7-01）。 */
async function contentFromInquiry(tx: Transaction, inquiryId: string): Promise<Content> {
  const [inquiry] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
  const services = await tx
    .select({ serviceType: inquiryServices.serviceType })
    .from(inquiryServices)
    .where(eq(inquiryServices.inquiryId, inquiryId))
    .orderBy(asc(inquiryServices.serviceType));
  const { projectName, city, buildingType, contactName } = inquiry!;
  return {
    title: projectName || `${city}${buildingTypes[buildingType]}项目`,
    recipient: contactName,
    items: services.map(({ serviceType }) => ({
      name: serviceTypes[serviceType],
      description: "",
      quantity: 100,
      unit: "项",
      unitPrice: 0,
    })),
    discount: 0,
    taxRate: null,
    paymentMilestones: businessDefaults.paymentMilestones.map((milestone) => ({ ...milestone })),
    includedRevisions: businessDefaults.includedRevisions,
    validDays: businessDefaults.quoteValidDays,
    schedule: "",
    notes: "",
    internalNote: "",
  };
}

/** 新版本从上一版复制，只改要改的地方。 */
async function contentFromQuote(tx: Transaction, quoteId: string): Promise<Content> {
  const [quote] = await tx.select().from(quotes).where(eq(quotes.id, quoteId));
  const items = await tx
    .select()
    .from(quoteItems)
    .where(eq(quoteItems.quoteId, quoteId))
    .orderBy(asc(quoteItems.position));
  const { title, recipient, discount, taxRate, includedRevisions, validDays, schedule, notes, internalNote } = quote!;
  return {
    title,
    recipient,
    discount,
    taxRate,
    includedRevisions,
    validDays,
    schedule,
    notes,
    internalNote,
    paymentMilestones: quote!.paymentMilestones.map(({ name, percent }) => ({ name, percent })),
    items: items.map(({ name, description, quantity, unit, unitPrice }) => ({
      name,
      description,
      quantity: parseDecimal(quantity, 2)!,
      unit,
      unitPrice,
    })),
  };
}

/**
 * 编制报价：第一次从询单带入资料，之后从上一版复制为新版本。已经有草稿时直接返回它，
 * 两个人同时点也只有一份。
 */
export async function createQuoteDraft(actor: Actor, inquiryId: string): Promise<{ quoteId: string }> {
  authorize(actor, "quote.draft");
  return getDb().transaction(async (tx) => {
    const inquiry = await lockInquiry(tx, actor, inquiryId);
    const [draft] = await tx
      .select({ id: quotes.id })
      .from(quotes)
      .where(and(eq(quotes.inquiryId, inquiryId), eq(quotes.status, "draft")));
    if (draft) return { quoteId: draft.id };
    if (!["evaluating", "awaiting_info", "quoted"].includes(inquiry.status)) {
      throw new AppError(
        "conflict",
        inquiry.status === "new"
          ? "请先指定负责人、转为评估中，再编制报价。"
          : "这条询单已经结束，不能再编制报价。",
      );
    }
    const [latest] = await tx
      .select({ id: quotes.id, number: quotes.number })
      .from(quotes)
      .where(and(eq(quotes.inquiryId, inquiryId), ne(quotes.status, "voided")))
      .orderBy(desc(quotes.versionNumber))
      .limit(1);
    // 作废的草稿也占用过版本号，不重复使用
    const [used] = await tx
      .select({ last: max(quotes.versionNumber), number: max(quotes.number) })
      .from(quotes)
      .where(eq(quotes.inquiryId, inquiryId));
    const { items, ...content } = latest
      ? await contentFromQuote(tx, latest.id)
      : await contentFromInquiry(tx, inquiryId);
    const [created] = await tx
      .insert(quotes)
      .values({
        ...content,
        ...amountsOf({ items, ...content }),
        inquiryId,
        number: used?.number ?? (await nextDocumentNumber(tx, documentPrefixes.quote)),
        versionNumber: (used?.last ?? 0) + 1,
        createdBy: actor.userId,
      })
      .returning({ id: quotes.id });
    const quoteId = created!.id;
    await writeItems(tx, quoteId, items);
    await recordStatusChange(tx, {
      objectType: "quote",
      objectId: quoteId,
      from: null,
      to: "draft",
      actorId: actor.userId,
    });
    return { quoteId };
  });
}

/** 保存草稿。金额全部重算；发送过的不能改（R7-T2、R7-T3）。 */
export async function saveQuoteDraft(
  actor: Actor,
  { quoteId, version, items, ...content }: QuoteDraft,
  ip: string,
): Promise<{ total: number }> {
  authorize(actor, "quote.draft");
  return getDb().transaction(async (tx) => {
    const { quote } = await lockQuote(tx, actor, quoteId);
    if (quote.status !== "draft") {
      throw new AppError("conflict", "这份报价已经发送，内容不能再改。需要调整时，请新建版本。");
    }
    if (quote.version !== version) throw editedByOthers();
    const amounts = amountsOf({ items, ...content });
    await tx
      .update(quotes)
      .set({ ...content, ...amounts, version: sql`${quotes.version} + 1` })
      .where(eq(quotes.id, quoteId));
    await tx.delete(quoteItems).where(eq(quoteItems.quoteId, quoteId));
    await writeItems(tx, quoteId, items);
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "quote.saved",
      objectType: "quote",
      objectId: quoteId,
      changes: { total: { from: quote.total, to: amounts.total }, items: items.length },
      ip,
    });
    return { total: amounts.total };
  });
}

/** 作废一份不用的草稿。 */
export async function voidQuoteDraft(
  actor: Actor,
  { quoteId, version }: { quoteId: string; version: number },
  ip: string,
): Promise<void> {
  authorize(actor, "quote.send");
  await getDb().transaction(async (tx) => {
    const { quote } = await lockQuote(tx, actor, quoteId);
    if (quote.version !== version) throw editedByOthers();
    await changeStatus(tx, quote, { to: "voided", operator: "admin", actorId: actor.userId });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "quote.voided",
      objectType: "quote",
      objectId: quoteId,
      ip,
    });
  });
}
