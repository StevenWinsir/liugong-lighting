import { documentPrefixes } from "@/config/business";
import { projects } from "@/db/schema";
import { recordAudit, recordStatusChange } from "@/modules/audit";
import { isActiveStaff } from "@/modules/identity";
import type { Transaction } from "@/server/db";
import { nextDocumentNumber } from "@/server/document-number";
import { notifyProject } from "./notices";

/**
 * 立项。只由 quote 模块在接受报价的同一事务里调用（handoff R7-05）：
 * 任何一步失败，报价也不会变成已接受。一份报价只能有一个项目，由数据库唯一约束保证。
 */
export async function createProject(
  tx: Transaction,
  {
    quote,
    inquiry,
    actorId,
  }: {
    quote: { id: string; title: string; number: string };
    inquiry: { id: string; customerId: string | null; assigneeId: string | null };
    actorId: string;
  },
): Promise<string> {
  const { assigneeId } = inquiry;
  const [project] = await tx
    .insert(projects)
    .values({
      number: await nextDocumentNumber(tx, documentPrefixes.project),
      inquiryId: inquiry.id,
      quoteId: quote.id,
      customerId: inquiry.customerId,
      name: quote.title,
      // 询单负责人接着负责项目；账号已停用时由管理员重新指定
      managerId: assigneeId && (await isActiveStaff(tx, assigneeId)) ? assigneeId : null,
    })
    .returning();
  await recordStatusChange(tx, {
    objectType: "project",
    objectId: project!.id,
    from: null,
    to: "pending",
    reason: `由报价 ${quote.number} 立项`,
    actorId,
  });
  await recordAudit(tx, {
    actorId,
    action: "project.created",
    objectType: "project",
    objectId: project!.id,
    changes: { quoteId: quote.id },
  });
  await notifyProject(tx, project!, {
    event: "projectReminder",
    key: "created",
    summary: "报价已接受，项目自动建立。请安排成员、计划和里程碑。",
    only: "staff",
  });
  return project!.id;
}
