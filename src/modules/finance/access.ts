import { and, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { messages } from "@/config/messages";
import { contracts, inquiries, invoices, projects } from "@/db/schema";
import { authorize, deny, scopeOf, type Actor } from "@/modules/identity";
import type { Transaction } from "@/server/db";
import { AppError } from "@/server/errors";

export const notFound = () => new AppError("not_found", messages.targetNotFound);

/** 合同与收款：客户只看自己的，设计师一律不可见（handoff 12.2）。直接带进查询，须已连接 projects。 */
export function visibleFinance(actor: Actor): SQL {
  const scope = scopeOf(actor, "finance.view");
  if (!scope) deny(actor, "finance.view");
  return and(isNull(projects.deletedAt), scope === "own" ? eq(projects.customerId, actor.userId) : undefined)!;
}

/** 后台的收款页面和操作。 */
export function assertFinanceManager(actor: Actor): void {
  authorize(actor, "finance.manage");
}

export function assertCustomer(actor: Actor): void {
  if (scopeOf(actor, "finance.view") !== "own") deny(actor, "finance.view");
}

export type FinanceProject = Pick<
  typeof projects.$inferSelect,
  "id" | "number" | "customerId" | "inquiryId" | "quoteId" | "status"
>;

/** 锁定项目。合同、收款、开票和项目状态变更都从这里排队，不会互相等待。 */
export async function lockFinance(tx: Transaction, projectId: string): Promise<FinanceProject> {
  const [project] = await tx
    .select({
      id: projects.id,
      number: projects.number,
      customerId: projects.customerId,
      inquiryId: projects.inquiryId,
      quoteId: projects.quoteId,
      status: projects.status,
    })
    .from(projects)
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
    .for("update");
  if (!project) throw notFound();
  return project;
}

export async function contractOf(tx: Transaction, projectId: string) {
  const [contract] = await tx.select().from(contracts).where(eq(contracts.projectId, projectId));
  return contract;
}

/** 有账号的通知到账号，还没登录过的发到询单上的邮箱。都没有时为空。 */
export async function customerOf(tx: Transaction, { customerId, inquiryId }: FinanceProject) {
  if (customerId) return { userId: customerId };
  const [inquiry] = await tx.select({ email: inquiries.email }).from(inquiries).where(eq(inquiries.id, inquiryId));
  return inquiry?.email ? { email: inquiry.email } : undefined;
}

/** 某个节点的实收合计。放在子查询里，所以写全表名。 */
export const receivedOf = (planId: SQL): SQL<number> =>
  sql<number>`(select coalesce(sum(r.amount), 0) from payment_records r where r.plan_id = ${planId})`.mapWith(Number);

/** 没有作废的发票合计，不能超过合同金额。登记发票和修改合同时都要核对。 */
export async function invoicedOf(tx: Transaction, projectId: string): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${invoices.amount}), 0)`.mapWith(Number) })
    .from(invoices)
    .where(and(eq(invoices.projectId, projectId), ne(invoices.status, "voided")));
  return row!.total;
}
