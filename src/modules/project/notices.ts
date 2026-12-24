import { eq } from "drizzle-orm";
import type { NotificationEvent } from "@/config/notifications";
import {
  adminDeliverableHref,
  adminProjectHref,
  portalDeliverableHref,
  portalProjectHref,
} from "@/config/routes";
import { inquiries, projectMembers, projects } from "@/db/schema";
import { isActiveStaff, listAdminIds } from "@/modules/identity";
import { notify } from "@/modules/notification";
import type { Transaction } from "@/server/db";

export type NoticeProject = Pick<
  typeof projects.$inferSelect,
  "id" | "number" | "managerId" | "customerId" | "inquiryId"
>;

/** 负责人和成员。都没有（或账号已停用）时，提醒全部管理员。 */
export async function teamOf(tx: Transaction, project: Pick<NoticeProject, "id" | "managerId">): Promise<string[]> {
  const members = await tx
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(eq(projectMembers.projectId, project.id));
  const candidates = new Set([...(project.managerId ? [project.managerId] : []), ...members.map(({ userId }) => userId)]);
  const active: string[] = [];
  for (const userId of candidates) if (await isActiveStaff(tx, userId)) active.push(userId);
  return active.length > 0 ? active : listAdminIds(tx);
}

/** 有账号的通知到账号，还没登录过的发到询单上的邮箱。都没有时为空。 */
async function customerOf(tx: Transaction, { customerId, inquiryId }: NoticeProject) {
  if (customerId) return { userId: customerId };
  const [inquiry] = await tx
    .select({ email: inquiries.email })
    .from(inquiries)
    .where(eq(inquiries.id, inquiryId));
  return inquiry?.email ? { email: inquiry.email } : undefined;
}

/** 发出项目相关的通知。摘要里不写金额、联系方式和文件链接（handoff 15.3）。 */
export async function notifyProject(
  tx: Transaction,
  project: NoticeProject,
  {
    event,
    key,
    summary,
    only,
    deliverableId,
    except,
    mergeKey,
  }: {
    event: NotificationEvent;
    key: string;
    summary: string;
    only?: "customer" | "staff";
    /** 打开成果页，而不是项目页 */
    deliverableId?: string;
    /** 不通知操作人自己 */
    except?: string;
    mergeKey?: string;
  },
): Promise<void> {
  await notify(tx, {
    event,
    eventKey: `project:${project.id}:${key}`,
    params: { number: project.number, summary },
    customer: only === "staff" ? undefined : await customerOf(tx, project),
    staffIds: only === "customer" ? [] : (await teamOf(tx, project)).filter((id) => id !== except),
    href: deliverableId
      ? {
          customer: portalDeliverableHref(project.id, deliverableId),
          staff: adminDeliverableHref(project.id, deliverableId),
        }
      : { customer: portalProjectHref(project.id), staff: adminProjectHref(project.id) },
    only,
    mergeKey,
  });
}
