import { eq, sql } from "drizzle-orm";
import { formatFen } from "@/config/money";
import { adminProjectFinanceHref, portalProjectHref } from "@/config/routes";
import { contracts, paymentPlans, paymentRecords, paymentVouchers, projects } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { claimFiles } from "@/modules/file";
import type { Actor } from "@/modules/identity";
import { notify } from "@/modules/notification";
import { today } from "@/server/dates";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { assertFinanceManager, customerOf, lockFinance, notFound, receivedOf, type FinanceProject } from "./access";
import { settlementOf } from "./contracts";
import type { PaymentInput } from "./rules";

/** 锁定节点所在的项目，再取节点。登记和冲销都按这个顺序，合计不会算错。 */
async function lockPlan(tx: Transaction, planId: string) {
  const [found] = await tx
    .select({ projectId: contracts.projectId })
    .from(paymentPlans)
    .innerJoin(contracts, eq(contracts.id, paymentPlans.contractId))
    .innerJoin(projects, eq(projects.id, contracts.projectId))
    .where(eq(paymentPlans.id, planId));
  if (!found) throw notFound();
  const project = await lockFinance(tx, found.projectId);
  const [plan] = await tx
    .select({
      id: paymentPlans.id,
      name: paymentPlans.name,
      amount: paymentPlans.amount,
      received: receivedOf(sql`payment_plans.id`),
    })
    .from(paymentPlans)
    .where(eq(paymentPlans.id, planId));
  if (!plan) throw notFound();
  return { project, plan };
}

/** 登记一笔到账。可以分多次登记，合计不能超过节点的应收（R8-02）。 */
export async function recordPayment(actor: Actor, input: PaymentInput, ip: string): Promise<void> {
  assertFinanceManager(actor);
  const { planId, recordId, fileIds, ...payment } = input;
  await getDb().transaction(async (tx) => {
    const { project, plan } = await lockPlan(tx, planId);
    const [repeated] = await tx
      .select({ planId: paymentRecords.planId })
      .from(paymentRecords)
      .where(eq(paymentRecords.id, recordId));
    // 双击或网络重试：上一次已经登记成功
    if (repeated) return;
    const { rows } = await tx.execute<{ future: boolean }>(sql`select ${payment.receivedOn}::date > ${today} as future`);
    if (rows[0]!.future) throw new AppError("invalid_input", "到账日期不能晚于今天。");
    const outstanding = plan.amount - plan.received;
    if (payment.amount > outstanding) {
      throw new AppError(
        "conflict",
        outstanding === 0
          ? `节点“${plan.name}”已经收齐，请选择其他节点。`
          : `节点“${plan.name}”还剩 ${formatFen(outstanding)} 未收，超出的部分请登记到下一个节点。`,
      );
    }
    await tx.insert(paymentRecords).values({ id: recordId, planId, ...payment, recordedBy: actor.userId });
    if (fileIds.length > 0) {
      await claimFiles(tx, actor, { fileIds, scene: "contractVoucher", owner: { type: "payment", id: recordId } });
      await tx.insert(paymentVouchers).values(fileIds.map((fileId) => ({ recordId, fileId })));
    }
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "payment.recorded",
      objectType: "project",
      objectId: project.id,
      changes: { recordId, plan: plan.name, amount: payment.amount, receivedOn: payment.receivedOn, vouchers: fileIds },
      ip,
    });
    const { settled } = await settlementOf(tx, project.id);
    await notifyRecorded(
      tx,
      project,
      recordId,
      `“${plan.name}”的款项已经登记。${settled ? "款项已全部结清，已确认的成果可以下载正式版了。" : ""}`,
    );
  });
}

/** 冲销一笔录错的收款：写一条金额相反的记录，原记录保留。一条只能冲销一次。 */
export async function reversePayment(
  actor: Actor,
  { recordId, reason }: { recordId: string; reason: string },
  ip: string,
): Promise<void> {
  assertFinanceManager(actor);
  await getDb().transaction(async (tx) => {
    const [origin] = await tx.select().from(paymentRecords).where(eq(paymentRecords.id, recordId));
    if (!origin) throw notFound();
    const { project, plan } = await lockPlan(tx, origin.planId);
    if (origin.reversesId) throw new AppError("conflict", "这一条本身就是冲销，不能再冲销。需要时请重新登记收款。");
    const [reversed] = await tx
      .select({ id: paymentRecords.id })
      .from(paymentRecords)
      .where(eq(paymentRecords.reversesId, recordId));
    if (reversed) throw new AppError("conflict", "这一笔已经冲销过了。");
    await tx.insert(paymentRecords).values({
      planId: origin.planId,
      amount: -origin.amount,
      receivedOn: origin.receivedOn,
      payer: origin.payer,
      reversesId: recordId,
      note: reason,
      recordedBy: actor.userId,
    });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "payment.reversed",
      objectType: "project",
      objectId: project.id,
      changes: { recordId, plan: plan.name, amount: origin.amount, reason },
      ip,
    });
  });
}

/** 客户收站内信和邮件，工作室只通知管理员：设计师看不到收款。摘要不写金额（handoff 15.3）。 */
async function notifyRecorded(tx: Transaction, project: FinanceProject, recordId: string, summary: string) {
  await notify(tx, {
    event: "paymentRecorded",
    eventKey: `payment:${recordId}`,
    params: { number: project.number, summary },
    customer: await customerOf(tx, project),
    href: { customer: portalProjectHref(project.id), staff: adminProjectFinanceHref(project.id) },
  });
}
