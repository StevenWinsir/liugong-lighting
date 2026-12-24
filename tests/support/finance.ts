import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { contracts, paymentPlans } from "@/db/schema";
import { contractSchema, paymentSchema, recordPayment, saveContract } from "@/modules/finance";
import type { Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { ip } from "./projects";

type Plan = { id?: string; name: string; amount: string; dueOn?: string; condition?: string };
export const threePlans: Plan[] = [
  { name: "签约", amount: "4000", dueOn: "2026-01-05" },
  { name: "方案确认", amount: "3000.50", dueOn: "2099-01-05" },
  { name: "交付前", amount: "2999.50" },
];

export const contractInput = (projectId: string, overrides: Record<string, unknown> = {}) =>
  contractSchema.parse({ projectId, version: 0, number: "", amount: "10000", signedOn: "2026-01-01", plans: threePlans, ...overrides });

/** 登记合同，返回按顺序排列的收款节点。 */
export async function addContract(admin: Actor, projectId: string, overrides: Record<string, unknown> = {}) {
  await saveContract(admin, contractInput(projectId, overrides), ip);
  return plansOf(projectId);
}

export async function plansOf(projectId: string) {
  return getDb()
    .select({ id: paymentPlans.id, name: paymentPlans.name, amount: paymentPlans.amount })
    .from(paymentPlans)
    .innerJoin(contracts, eq(contracts.id, paymentPlans.contractId))
    .where(eq(contracts.projectId, projectId))
    .orderBy(asc(paymentPlans.position));
}

/** 登记一笔到账，返回这条记录的编号。 */
export async function pay(admin: Actor, planId: string, amount: string, overrides: Record<string, unknown> = {}) {
  const recordId = randomUUID();
  const input = { planId, amount, receivedOn: "2026-01-06", payer: "某某置业有限公司", recordId, ...overrides };
  await recordPayment(admin, paymentSchema.parse(input), ip);
  return recordId;
}

/** 登记合同并全部收齐。 */
export async function settle(admin: Actor, projectId: string) {
  for (const plan of await addContract(admin, projectId)) await pay(admin, plan.id, String(plan.amount / 100));
}
