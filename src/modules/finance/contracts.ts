import { and, count, eq, inArray, notInArray, sql } from "drizzle-orm";
import { documentPrefixes } from "@/config/business";
import { financeLimits } from "@/config/limits";
import { formatFen } from "@/config/money";
import { contractFiles, contracts, paymentPlans } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { claimFiles, discardFile } from "@/modules/file";
import type { Actor } from "@/modules/identity";
import { getDb, type Database, type Transaction } from "@/server/db";
import { nextDocumentNumber } from "@/server/document-number";
import { AppError } from "@/server/errors";
import { assertFinanceManager, contractOf, invoicedOf, lockFinance, notFound, receivedOf } from "./access";
import type { ContractInput } from "./rules";

const editedByOthers = () =>
  new AppError(
    "conflict",
    "合同刚被其他人改过，这次没有保存。您填写的内容还在，请先复制需要保留的部分，再刷新页面核对最新内容后重新操作。",
  );

/**
 * 登记或修改合同，连同收款节点一起保存（R8-01、R8-02）。各节点合计必须等于合同金额：
 * 输入规则查一次，数据库在事务提交时再查一次（迁移 0010）。
 */
export async function saveContract(actor: Actor, input: ContractInput, ip: string): Promise<void> {
  assertFinanceManager(actor);
  const { projectId, version, amount, signedOn, plans, fileIds } = input;
  await getDb().transaction(async (tx) => {
    const project = await lockFinance(tx, projectId);
    const existing = await contractOf(tx, projectId);
    if ((existing?.version ?? 0) !== version) throw editedByOthers();
    if (existing && (project.status === "completed" || project.status === "terminated")) {
      throw new AppError("conflict", "项目已经结束，合同和收款计划不能再修改。");
    }
    const invoiced = await invoicedOf(tx, projectId);
    if (amount < invoiced) {
      throw new AppError(
        "conflict",
        `这个项目已经登记了 ${formatFen(invoiced)} 的发票，合同金额不能改得更小。请先作废或红冲多出的发票。`,
      );
    }
    const number =
      input.number || existing?.number || (await nextDocumentNumber(tx, documentPrefixes.contract));
    const [taken] = await tx
      .select({ projectId: contracts.projectId })
      .from(contracts)
      .where(eq(contracts.number, number));
    if (taken && taken.projectId !== projectId) {
      throw new AppError("conflict", `合同编号 ${number} 已经用在另一个项目上，请核对。`);
    }
    const [contract] = existing
      ? await tx
          .update(contracts)
          .set({ number, amount, signedOn, version: sql`${contracts.version} + 1` })
          .where(eq(contracts.id, existing.id))
          .returning()
      : await tx
          .insert(contracts)
          .values({ projectId, number, amount, signedOn, createdBy: actor.userId })
          .returning();
    await savePlans(tx, contract!.id, plans);
    await attachScans(tx, actor, contract!.id, fileIds);
    await recordAudit(tx, {
      actorId: actor.userId,
      action: existing ? "contract.updated" : "contract.created",
      objectType: "project",
      objectId: projectId,
      changes: {
        ...(existing && { from: { number: existing.number, amount: existing.amount, signedOn: existing.signedOn } }),
        to: { number, amount, signedOn },
        plans: plans.map((plan) => ({ name: plan.name, amount: plan.amount, dueOn: plan.dueOn })),
        scans: fileIds,
      },
      ip,
    });
  });
}

/** 按提交的顺序保存节点。登记过收款的节点不能删，应收也不能改到小于已收。 */
async function savePlans(tx: Transaction, contractId: string, plans: ContractInput["plans"]): Promise<void> {
  const current = await tx
    .select({
      id: paymentPlans.id,
      name: paymentPlans.name,
      received: receivedOf(sql`payment_plans.id`),
      hasRecords: sql<boolean>`exists (select 1 from payment_records r where r.plan_id = payment_plans.id)`,
    })
    .from(paymentPlans)
    .where(eq(paymentPlans.contractId, contractId));
  const kept = plans.flatMap(({ id }) => (id ? [id] : []));
  if (new Set(kept).size !== kept.length || kept.some((id) => !current.some((plan) => plan.id === id))) {
    throw editedByOthers();
  }
  const lost = current.find(({ id, hasRecords }) => hasRecords && !kept.includes(id));
  if (lost) throw new AppError("conflict", `节点“${lost.name}”已经登记过收款，不能删除。`);
  await tx
    .delete(paymentPlans)
    .where(and(eq(paymentPlans.contractId, contractId), kept.length > 0 ? notInArray(paymentPlans.id, kept) : undefined));
  for (const [position, { id, ...plan }] of plans.entries()) {
    const received = current.find((item) => item.id === id)?.received ?? 0;
    if (plan.amount < received) {
      throw new AppError("conflict", `节点“${plan.name}”已收 ${formatFen(received)}，应收金额不能改得更小。`);
    }
    if (id) await tx.update(paymentPlans).set({ ...plan, position }).where(eq(paymentPlans.id, id));
    else await tx.insert(paymentPlans).values({ ...plan, position, contractId });
  }
}

async function attachScans(tx: Transaction, actor: Actor, contractId: string, fileIds: readonly string[]) {
  if (fileIds.length === 0) return;
  const [existing] = await tx
    .select({ total: count() })
    .from(contractFiles)
    .where(eq(contractFiles.contractId, contractId));
  if (existing!.total + fileIds.length > financeLimits.maxContractFiles) {
    throw new AppError("conflict", `合同扫描件最多 ${financeLimits.maxContractFiles} 个，请先移除不需要的。`);
  }
  await claimFiles(tx, actor, { fileIds, scene: "contractVoucher", owner: { type: "contract", id: contractId } });
  await tx.insert(contractFiles).values(fileIds.map((fileId) => ({ contractId, fileId })));
}

/** 移除传错的扫描件。文件保留 30 天后由清理任务删除。 */
export async function removeContractFile(
  actor: Actor,
  { projectId, fileId }: { projectId: string; fileId: string },
  ip: string,
): Promise<void> {
  assertFinanceManager(actor);
  await getDb().transaction(async (tx) => {
    await lockFinance(tx, projectId);
    const contract = await contractOf(tx, projectId);
    if (!contract) throw notFound();
    const removed = await tx
      .delete(contractFiles)
      .where(and(eq(contractFiles.contractId, contract.id), inArray(contractFiles.fileId, [fileId])))
      .returning({ fileId: contractFiles.fileId });
    if (removed.length === 0) throw notFound();
    await discardFile(tx, fileId);
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "contract.file_removed",
      objectType: "project",
      objectId: projectId,
      changes: { fileId },
      ip,
    });
  });
}

/** 合同在不在、首笔款到没到、有没有结清。项目变更状态时核对（handoff 10.4）。 */
export async function settlementOf(db: Database | Transaction, projectId: string) {
  const plans = await db
    .select({ amount: paymentPlans.amount, received: receivedOf(sql`payment_plans.id`) })
    .from(paymentPlans)
    .innerJoin(contracts, eq(contracts.id, paymentPlans.contractId))
    .where(eq(contracts.projectId, projectId))
    .orderBy(paymentPlans.position);
  const isPaid = ({ amount, received }: { amount: number; received: number }) => received >= amount;
  return {
    hasContract: plans.length > 0,
    firstPaid: plans.length > 0 && isPaid(plans[0]!),
    settled: plans.length > 0 && plans.every(isPaid),
  };
}
export type Settlement = Awaited<ReturnType<typeof settlementOf>>;
