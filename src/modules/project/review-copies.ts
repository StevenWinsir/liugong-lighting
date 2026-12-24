import { and, asc, eq, isNotNull, not, sql, type SQL } from "drizzle-orm";
import { site } from "@/config/site";
import { deliverableFiles, deliverables, deliverableVersions, files, projects } from "@/db/schema";
import { createReviewCopy, reviewCopyReady } from "@/modules/file";
import { getDb } from "@/server/db";
import { getLogger } from "@/server/logger";

/** 已提交的一版里，水印副本还没有生成的预览版。visible 限定当前用户能看到的项目。 */
export const pendingPreviews = (versionId: string, visible?: SQL) =>
  getDb()
    .select({
      fileId: files.id,
      projectNumber: projects.number,
      submittedOn: sql<string>`to_char(${deliverableVersions.submittedAt} at time zone ${site.timeZone}, 'YYYY-MM-DD')`,
    })
    .from(deliverableFiles)
    .innerJoin(files, eq(files.id, deliverableFiles.fileId))
    .innerJoin(deliverableVersions, eq(deliverableVersions.id, deliverableFiles.versionId))
    .innerJoin(deliverables, eq(deliverables.id, deliverableVersions.deliverableId))
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .where(
      and(
        eq(deliverableFiles.versionId, versionId),
        eq(deliverableFiles.kind, "preview"),
        isNotNull(deliverableVersions.submittedAt),
        not(reviewCopyReady()),
        visible,
      ),
    )
    .orderBy(asc(deliverableFiles.createdAt), asc(files.id));

/** 给提交审核的一版生成带水印的副本（R7-09）。可以重复执行，只处理还没有的。 */
export async function prepareReviewCopies(versionId: string): Promise<void> {
  const pending = await pendingPreviews(versionId);
  for (const { fileId, projectNumber, submittedOn } of pending) {
    await createReviewCopy(fileId, `审核稿 ${projectNumber} ${submittedOn}`);
  }
  getLogger().info({ versionId, files: pending.length }, "审核稿已生成");
}
