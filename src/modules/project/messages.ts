import { projectLimits } from "@/config/limits";
import { projectMessages } from "@/db/schema";
import type { Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { enforceRateLimits } from "@/server/rate-limit";
import { lockProject } from "./access";
import { notifyProject } from "./notices";

/**
 * 写一条项目留言（R7-10）。员工选择给客户看，还是仅内部可见；客户写的一律双方可见，
 * 传来的“仅内部”标记不采用。内部留言只通知工作室成员。
 */
export async function postMessage(
  actor: Actor,
  { projectId, content, isInternal }: { projectId: string; content: string; isInternal: boolean },
): Promise<void> {
  await enforceRateLimits([
    {
      key: `project-message:${actor.userId}`,
      max: projectLimits.messagesPerHour,
      windowSeconds: 3600,
      message: (seconds) => `留言过于频繁，请 ${Math.ceil(seconds / 60)} 分钟后再试。`,
    },
  ]);
  const fromCustomer = actor.role === "customer";
  const internal = !fromCustomer && isInternal;
  await getDb().transaction(async (tx) => {
    const project = await lockProject(tx, actor, projectId, "share");
    const [message] = await tx
      .insert(projectMessages)
      .values({ projectId, authorId: actor.userId, content, isInternal: internal })
      .returning({ id: projectMessages.id });
    const notice = { event: "projectMessage", key: `message:${message!.id}` } as const;
    if (fromCustomer) {
      await notifyProject(tx, project, { ...notice, summary: "客户有新留言，请到项目里查看并回复。", only: "staff" });
      return;
    }
    await notifyProject(tx, project, {
      ...notice,
      key: `${notice.key}:staff`,
      summary: internal ? "有新的内部留言。" : "已给客户留言。",
      only: "staff",
      except: actor.userId,
    });
    if (!internal) {
      await notifyProject(tx, project, {
        ...notice,
        summary: "工作室给您留言了，请登录后查看。",
        only: "customer",
        // 一小时内的多条留言合成一封邮件（handoff 15.3）
        mergeKey: `project:${projectId}`,
      });
    }
  });
}
