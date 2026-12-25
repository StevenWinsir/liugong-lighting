import { and, asc, eq } from "drizzle-orm";
import { projectMessages, projects } from "@/db/schema";
import { getDb, type Transaction } from "@/server/db";
import { redactText } from "@/server/redact";

/** 客户自己写的留言，供导出个人信息副本使用。 */
export const messagesOfCustomer = (customerId: string) =>
  getDb()
    .select({ project: projects.number, content: projectMessages.content, createdAt: projectMessages.createdAt })
    .from(projectMessages)
    .innerJoin(projects, eq(projects.id, projectMessages.projectId))
    .where(and(eq(projectMessages.authorId, customerId), eq(projectMessages.isInternal, false)))
    .orderBy(asc(projectMessages.createdAt));

/** 客户注销：留言是项目往来的记录，保留内容，遮盖里面的手机号和邮箱。 */
export async function maskCustomerMessages(tx: Transaction, customerId: string): Promise<void> {
  const rows = await tx
    .select({ id: projectMessages.id, content: projectMessages.content })
    .from(projectMessages)
    .where(eq(projectMessages.authorId, customerId));
  for (const { id, content } of rows) {
    const masked = redactText(content);
    if (masked !== content) await tx.update(projectMessages).set({ content: masked }).where(eq(projectMessages.id, id));
  }
}
