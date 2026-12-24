import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { messages } from "@/config/messages";
import { inquiries } from "@/db/schema";
import { can, deny, scopeOf, type Actor } from "@/modules/identity";
import { AppError } from "@/server/errors";
import type { Operator } from "./rules";

/** 当前用户能看到的询单，直接带进数据库查询（handoff 12.3）。 */
export function visibleInquiries(actor: Actor): SQL {
  const scope = scopeOf(actor, "inquiry.view");
  if (!scope) deny(actor, "inquiry.view");
  return and(
    isNull(inquiries.deletedAt),
    scope === "own" ? eq(inquiries.customerId, actor.userId) : undefined,
  )!;
}

/** 这一行的联系方式能不能给当前员工看：管理员全部，设计师只限自己负责的（12.2）。 */
export function contactVisible(actor: Actor): SQL<boolean> {
  const scope = scopeOf(actor, "contact.view");
  if (scope === "all") return sql<boolean>`true`;
  if (scope === "assigned") return sql<boolean>`coalesce(${inquiries.assigneeId} = ${actor.userId}, false)`;
  return sql<boolean>`false`;
}

/** 当前员工对一条询单的身份，用于判断能做哪些流转。 */
export function operatorsOf(actor: Actor, assigneeId: string | null): Operator[] {
  if (actor.role === "customer" || !can(actor, "inquiry.view")) return [];
  const operators: Operator[] = ["staff"];
  if (assigneeId === actor.userId) operators.push("assignee");
  if (actor.role === "admin") operators.push("admin");
  return operators;
}

export const canHandle = (actor: Actor, assigneeId: string | null) =>
  can(actor, "inquiry.handle", { assigned: assigneeId === actor.userId });

export const notFound = () => new AppError("not_found", messages.targetNotFound);

export const editedByOthers = () =>
  new AppError(
    "conflict",
    "这条询单刚被其他人改过，这次没有保存。您填写的内容还在，请先复制需要保留的部分，再刷新页面核对最新内容后重新操作。",
  );
