import { and, eq, exists, isNull, sql } from "drizzle-orm";
import { inquiries, projects } from "@/db/schema";
import type { Actor } from "@/modules/identity";
import { getDb } from "@/server/db";

/**
 * 线下成交的项目，客户当时可能还没有账号。用询单上的邮箱登录后归到名下，
 * 规则与询单相同（handoff 13.3）。每次查询“我的项目”前执行。
 */
export async function claimProjects(actor: Actor): Promise<void> {
  if (actor.role !== "customer") return;
  await getDb()
    .update(projects)
    .set({ customerId: actor.userId })
    .where(
      and(
        isNull(projects.customerId),
        exists(
          getDb()
            .select({ one: sql`1` })
            .from(inquiries)
            .where(and(eq(inquiries.id, projects.inquiryId), eq(inquiries.email, actor.email))),
        ),
      ),
    );
}
