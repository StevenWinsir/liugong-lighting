import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { formatFen } from "@/config/money";
import { canTransition, invoiceWorkflow } from "@/config/workflow";
import { invoiceProfiles, invoices, projects } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { claimFiles } from "@/modules/file";
import type { Actor } from "@/modules/identity";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { assertCustomer, assertFinanceManager, contractOf, lockFinance, notFound } from "./access";
import type { InvoiceInput, InvoiceProfileInput, InvoiceStatus } from "./rules";

/** 客户自己的开票信息，没有填过时为 null。 */
export async function getMyInvoiceProfile(actor: Actor) {
  assertCustomer(actor);
  return profileOf(actor.userId);
}

export async function profileOf(customerId: string) {
  const [profile] = await getDb()
    .select({
      title: invoiceProfiles.title,
      taxNumber: invoiceProfiles.taxNumber,
      email: invoiceProfiles.email,
      phone: invoiceProfiles.phone,
      address: invoiceProfiles.address,
    })
    .from(invoiceProfiles)
    .where(eq(invoiceProfiles.customerId, customerId));
  return profile ?? null;
}

/** 客户填写抬头和收件信息（R8-03）。已经登记的发票不受影响。 */
export async function saveMyInvoiceProfile(actor: Actor, input: InvoiceProfileInput, ip: string): Promise<void> {
  assertCustomer(actor);
  const customerId = actor.userId;
  await getDb().transaction(async (tx) => {
    await tx
      .insert(invoiceProfiles)
      .values({ customerId, ...input })
      .onConflictDoUpdate({ target: invoiceProfiles.customerId, set: { ...input, updatedAt: sql`now()` } });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "invoice.profile_updated",
      objectType: "user",
      objectId: customerId,
      // 抬头可能是个人姓名；审计日志不能修改，只记改过，不记内容
      changes: { filled: Object.entries(input).flatMap(([key, value]) => (value ? [key] : [])) },
      ip,
    });
  });
}

/** 登记一张待开具的发票。没有作废的发票合计不能超过合同金额。 */
export async function createInvoice(actor: Actor, input: InvoiceInput, ip: string): Promise<void> {
  assertFinanceManager(actor);
  await getDb().transaction(async (tx) => {
    await lockFinance(tx, input.projectId);
    const contract = await contractOf(tx, input.projectId);
    if (!contract) throw new AppError("conflict", "请先登记合同，再登记发票。");
    const [existing] = await tx
      .select({ total: sql<number>`coalesce(sum(${invoices.amount}), 0)`.mapWith(Number) })
      .from(invoices)
      .where(and(eq(invoices.projectId, input.projectId), ne(invoices.status, "voided")));
    const rest = contract.amount - existing!.total;
    if (input.amount > rest) {
      throw new AppError("conflict", `合同金额还剩 ${formatFen(Math.max(0, rest))} 没有开票，这一张超出了。`);
    }
    const [invoice] = await tx
      .insert(invoices)
      .values({ ...input, createdBy: actor.userId })
      .returning({ id: invoices.id });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "invoice.created",
      objectType: "project",
      objectId: input.projectId,
      changes: { invoiceId: invoice!.id, amount: input.amount, title: input.title },
      ip,
    });
  });
}

async function lockInvoice(tx: Transaction, invoiceId: string, to: InvoiceStatus) {
  const [found] = await tx
    .select({ projectId: invoices.projectId })
    .from(invoices)
    .innerJoin(projects, eq(projects.id, invoices.projectId))
    .where(and(eq(invoices.id, invoiceId), isNull(projects.deletedAt)));
  if (!found) throw notFound();
  await lockFinance(tx, found.projectId);
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!canTransition(invoiceWorkflow, invoice!.status, to)) {
    throw new AppError("conflict", `这张发票${invoiceWorkflow[invoice!.status].label}，不能再这样操作。请刷新页面。`);
  }
  return invoice!;
}

/** 登记已经开具：写号码和日期，上传发票文件。客户随后可以在门户下载。 */
export async function issueInvoice(
  actor: Actor,
  { invoiceId, number, issuedOn, fileIds }: { invoiceId: string; number: string; issuedOn: string; fileIds: string[] },
  ip: string,
): Promise<void> {
  assertFinanceManager(actor);
  await getDb().transaction(async (tx) => {
    const invoice = await lockInvoice(tx, invoiceId, "issued");
    await claimFiles(tx, actor, { fileIds, scene: "contractVoucher", owner: { type: "invoice", id: invoiceId } });
    await tx
      .update(invoices)
      .set({ status: "issued", number, issuedOn, fileId: fileIds[0]! })
      .where(eq(invoices.id, invoiceId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "invoice.issued",
      objectType: "project",
      objectId: invoice.projectId,
      changes: { invoiceId, number, issuedOn, fileId: fileIds[0] },
      ip,
    });
  });
}

/** 作废或红冲。记录保留，客户不再看到文件。 */
export async function voidInvoice(
  actor: Actor,
  { invoiceId, reason }: { invoiceId: string; reason: string },
  ip: string,
): Promise<void> {
  assertFinanceManager(actor);
  await getDb().transaction(async (tx) => {
    const invoice = await lockInvoice(tx, invoiceId, "voided");
    await tx.update(invoices).set({ status: "voided", voidReason: reason }).where(eq(invoices.id, invoiceId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "invoice.voided",
      objectType: "project",
      objectId: invoice.projectId,
      changes: { invoiceId, from: invoice.status, reason },
      ip,
    });
  });
}

/** 客户注销时删除开票信息。已经登记的发票依法保存，不受影响。 */
export async function removeInvoiceProfile(tx: Transaction, customerId: string): Promise<void> {
  await tx.delete(invoiceProfiles).where(eq(invoiceProfiles.customerId, customerId));
}
