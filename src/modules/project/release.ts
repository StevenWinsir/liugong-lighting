import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { finalReleases, projects, users } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { isProjectOpen, retainedUntil } from "@/modules/file";
import { settlementOf } from "@/modules/finance";
import { authorize, type Actor } from "@/modules/identity";
import { today } from "@/server/dates";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { lockProject, notFound, visibleProjects } from "./access";
import { notifyProject } from "./notices";
import type { FinalRelease } from "./rules";

/** 正在生效的放行。 */
const active = (projectId: string) =>
  and(
    eq(finalReleases.projectId, projectId),
    isNull(finalReleases.revokedAt),
    sql`(${finalReleases.until} is null or ${finalReleases.until} >= ${today})`,
  );

/**
 * 管理员放行正式版（R8-04、handoff 10.6）。对整个项目生效，但只开放客户已经确认的成果；
 * 之后确认的成果也随之开放。项目完结后重新开放时，必须写明开放到哪天（D7）。
 */
export async function releaseFinals(
  actor: Actor,
  { projectId, reason, until }: FinalRelease,
  ip: string,
): Promise<void> {
  authorize(actor, "source.release");
  await getDb().transaction(async (tx) => {
    const project = await lockProject(tx, actor, projectId);
    const isFinished = project.status === "completed";
    if (isFinished && !until) {
      throw new AppError("invalid_input", "项目已经完结，请写明重新开放到哪一天。");
    }
    if (until) {
      const { rows } = await tx.execute<{ past: boolean }>(sql`select ${until}::date < ${today} as past`);
      if (rows[0]!.past) throw new AppError("invalid_input", "开放到的日期不能早于今天。");
    }
    const [existing] = await tx.select({ id: finalReleases.id }).from(finalReleases).where(active(projectId));
    if (existing) throw new AppError("conflict", "这个项目已经放行，不用重复操作。需要改期时请先收回。");
    await tx.insert(finalReleases).values({ projectId, reason, until, releasedBy: actor.userId });
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "project.final_released",
      objectType: "project",
      objectId: projectId,
      changes: { reason, until },
      ip,
    });
    await notifyProject(tx, project, {
      event: "finalReleased",
      key: `released:${crypto.randomUUID()}`,
      summary: `已确认的成果现在可以下载正式版${until ? `，开放到 ${until}` : ""}。`,
      only: "customer",
    });
  });
}

/** 收回放行。款项已经结清的，客户仍然可以下载。 */
export async function revokeRelease(actor: Actor, { projectId }: { projectId: string }, ip: string): Promise<void> {
  authorize(actor, "source.release");
  await getDb().transaction(async (tx) => {
    await lockProject(tx, actor, projectId);
    const revoked = await tx
      .update(finalReleases)
      .set({ revokedAt: sql`now()`, revokedBy: actor.userId })
      .where(active(projectId))
      .returning({ id: finalReleases.id });
    if (revoked.length === 0) throw new AppError("conflict", "没有正在生效的放行，请刷新页面。");
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "project.release_revoked",
      objectType: "project",
      objectId: projectId,
      changes: { releases: revoked.map(({ id }) => id) },
      ip,
    });
  });
}

/** 后台：款项到了哪一步、正式版对客户是否开放，以及历次放行。只有管理员能看，设计师看不到结清情况。 */
export async function getFinalAccess(actor: Actor, projectId: string) {
  authorize(actor, "source.release");
  const [row] = await getDb()
    .select({ isOpen: isProjectOpen(), retainedUntil: retainedUntil() })
    .from(projects)
    .where(and(eq(projects.id, projectId), visibleProjects(actor)));
  if (!row) throw notFound();
  const releaser = alias(users, "releaser");
  const releases = await getDb()
    .select({
      id: finalReleases.id,
      reason: finalReleases.reason,
      until: finalReleases.until,
      createdAt: finalReleases.createdAt,
      revokedAt: finalReleases.revokedAt,
      releasedBy: sql<string>`coalesce(nullif(${releaser.name}, ''), ${releaser.email})`,
      isActive: sql<boolean>`(${active(projectId)})`,
    })
    .from(finalReleases)
    .innerJoin(releaser, eq(releaser.id, finalReleases.releasedBy))
    .where(eq(finalReleases.projectId, projectId))
    .orderBy(desc(finalReleases.createdAt))
    .limit(20);
  return { ...row, ...(await settlementOf(getDb(), projectId)), releases };
}
export type FinalAccess = Awaited<ReturnType<typeof getFinalAccess>>;
