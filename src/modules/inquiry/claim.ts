import { and, eq, isNull } from "drizzle-orm";
import { inquiries } from "@/db/schema";
import type { Actor } from "@/modules/identity";
import { getDb } from "@/server/db";

/**
 * 把同一邮箱、未登录时提交的询单归到这位客户名下（handoff 13.3）。
 * 客户只能用验证码登录，登录成功就说明邮箱是本人的；更换邮箱同样要验证，之后按新邮箱归并。
 * 每次查询“我的需求”前执行，因此登录之后才提交的也会归并。已经有归属的不动。
 */
export async function claimInquiries(actor: Actor): Promise<void> {
  if (actor.role !== "customer") return;
  await getDb()
    .update(inquiries)
    .set({ customerId: actor.userId })
    .where(and(isNull(inquiries.customerId), eq(inquiries.email, actor.email)));
}
