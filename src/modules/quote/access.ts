import { and, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { messages } from "@/config/messages";
import { inquiries, quotes } from "@/db/schema";
import { deny, scopeOf, type Actor } from "@/modules/identity";
import { AppError } from "@/server/errors";
import { customerStatuses } from "./rules";

/**
 * 当前用户能看到的报价，直接带进数据库查询（handoff 12.3）。查询必须已连接 inquiries。
 * 归属以询单为准：线下成交后客户才第一次登录时，归并询单就能看到报价。
 */
export function visibleQuotes(actor: Actor): SQL {
  const scope = scopeOf(actor, "quote.view");
  if (!scope) deny(actor, "quote.view");
  return and(
    isNull(inquiries.deletedAt),
    scope === "own"
      ? and(eq(inquiries.customerId, actor.userId), inArray(quotes.status, [...customerStatuses]))
      : undefined,
  )!;
}

export const notFound = () => new AppError("not_found", messages.targetNotFound);

export const editedByOthers = () =>
  new AppError(
    "conflict",
    "这份报价刚被其他人改过，这次没有保存。您填写的内容还在，请先复制需要保留的部分，再刷新页面核对最新内容后重新操作。",
  );
