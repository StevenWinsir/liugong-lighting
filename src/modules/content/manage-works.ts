import { randomUUID } from "node:crypto";
import { and, arrayContains, asc, count, desc, eq, isNull, ne, or, sql } from "drizzle-orm";
import { assetMinLongSide, assetPlacements } from "@/config/business";
import { cacheTags } from "@/config/cache";
import { files, users, workAssets, workAuthorizations, works, workScores } from "@/db/schema";
import { recordAudit, type AuditAction } from "@/modules/audit";
import { claimFiles, getPublicImages } from "@/modules/file";
import { authorize, type Actor } from "@/modules/identity";
import { messages } from "@/config/messages";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { enqueue } from "@/server/jobs";
import { readPublishFacts } from "./import-work";
import { assetScene, hasForbiddenPlaceholder, isDrawing, placeholderProblem } from "./work-assets";
import {
  assetProblems,
  publishProblems,
  type WorkAssetsInput,
  type WorkAuthorizationsInput,
  type WorkInfoInput,
  type WorkPublishInput,
  type WorkScoreInput,
} from "./work-rules";

/**
 * 后台维护作品（R6-09）。规则与录入命令相同；分节保存，每节比对版本号。
 * 已发布的作品：改资料和素材后不再符合发布条件的，不保存；
 * 补录不合格的评分、撤回授权的，保存并自动撤下，因为事实已经变了。
 */
export type WorkChange = {
  workId: string;
  /** 要立即刷新的缓存标签 */
  tags: string[];
  /** 因为不再符合发布条件而自动撤下时的原因 */
  takenDown: string[];
};

/** 作品只有几十个，按 handoff 4.4 仍设上限。 */
const LIST_LIMIT = 200;
const notFound = () => new AppError("not_found", messages.targetNotFound);

export async function listManagedWorks(actor: Actor) {
  authorize(actor, "content.manage");
  return getDb().transaction(async (tx) => {
    const rows = await tx
      .select({
        id: works.id,
        slug: works.slug,
        title: works.title,
        type: works.type,
        buildingType: works.buildingType,
        isPublished: works.isPublished,
        isFeatured: works.isFeatured,
        sortOrder: works.sortOrder,
        updatedAt: works.updatedAt,
      })
      .from(works)
      .where(isNull(works.deletedAt))
      .orderBy(desc(eq(works.type, "real_project")), asc(works.sortOrder), asc(works.createdAt))
      .limit(LIST_LIMIT);
    const items = [];
    for (const row of rows) {
      items.push({ ...row, problems: publishProblems(await readPublishFacts(tx, row.id)) });
    }
    return items;
  });
}
export type ManagedWorkRow = Awaited<ReturnType<typeof listManagedWorks>>[number];

export async function getManagedWork(actor: Actor, workId: string) {
  authorize(actor, "content.manage");
  const work = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(works)
      .where(and(eq(works.id, workId), isNull(works.deletedAt)));
    if (!row) throw notFound();
    const assets = await tx
      .select({
        id: workAssets.id,
        fileId: workAssets.fileId,
        fileName: files.originalName,
        type: workAssets.deliverableType,
        placement: workAssets.placement,
        drawingNumber: workAssets.drawingNumber,
        title: workAssets.drawingTitle,
        caption: workAssets.caption,
        alt: workAssets.altText,
        source: workAssets.source,
        license: workAssets.licenseNote,
        aiGenerated: workAssets.isAiGenerated,
        reviewed: sql<boolean>`${workAssets.reviewedAt} is not null`,
        reviewer: users.name,
      })
      .from(workAssets)
      .leftJoin(files, eq(files.id, workAssets.fileId))
      .leftJoin(users, eq(users.id, workAssets.reviewedBy))
      .where(eq(workAssets.workId, workId))
      .orderBy(asc(workAssets.sortOrder), asc(workAssets.id));
    const authorizations = await tx
      .select({
        licensor: workAuthorizations.licensor,
        scope: workAuthorizations.scope,
        validFrom: workAuthorizations.validFrom,
        validUntil: workAuthorizations.validUntil,
        fileId: workAuthorizations.fileId,
        fileName: files.originalName,
      })
      .from(workAuthorizations)
      .leftJoin(files, eq(files.id, workAuthorizations.fileId))
      .where(eq(workAuthorizations.workId, workId))
      .orderBy(asc(workAuthorizations.validFrom), asc(workAuthorizations.id));
    const scores = await tx
      .select({
        id: workScores.id,
        rendering: workScores.rendering,
        logic: workScores.logic,
        drawings: workScores.drawings,
        consistency: workScores.consistency,
        standards: workScores.standards,
        layout: workScores.layout,
        legal: workScores.legal,
        comment: workScores.comment,
        reviewer: users.name,
        createdAt: workScores.createdAt,
      })
      .from(workScores)
      .innerJoin(users, eq(users.id, workScores.reviewerId))
      .where(eq(workScores.workId, workId))
      .orderBy(desc(workScores.createdAt))
      .limit(10);
    const [brochure] = row.brochureFileId
      ? await tx
          .select({ fileId: files.id, fileName: files.originalName })
          .from(files)
          .where(eq(files.id, row.brochureFileId))
      : [];
    const problems = publishProblems(await readPublishFacts(tx, workId));
    return { ...row, assets, authorizations, scores, brochure: brochure ?? null, problems };
  });
  const images = await getPublicImages(work.assets.flatMap(({ fileId }) => fileId ?? []));
  return {
    ...work,
    assets: work.assets.map((asset) => {
      const image = asset.fileId ? images.get(asset.fileId) : undefined;
      return { ...asset, thumbnail: image?.webp[0]?.src ?? null, warning: sizeWarning(asset.type, image) };
    }),
  };
}
export type ManagedWork = Awaited<ReturnType<typeof getManagedWork>>;

/** 图片太小时提醒，不阻止保存。 */
function sizeWarning(
  type: Parameters<typeof isDrawing>[0],
  image: { width: number; height: number } | undefined,
): string | null {
  if (!image) return "文件不可用，请重新上传";
  const minimum = isDrawing(type) ? assetMinLongSide.drawing : assetMinLongSide.rendering;
  const longSide = Math.max(image.width, image.height);
  return longSide < minimum ? `长边只有 ${longSide} 像素，建议不低于 ${minimum}` : null;
}

async function lockWork(tx: Transaction, { workId, version }: { workId: string; version: number }) {
  const [work] = await tx
    .select({
      id: works.id,
      slug: works.slug,
      previousSlugs: works.previousSlugs,
      type: works.type,
      isPublished: works.isPublished,
      brochureFileId: works.brochureFileId,
      version: works.version,
    })
    .from(works)
    .where(and(eq(works.id, workId), isNull(works.deletedAt)))
    .for("update");
  if (!work) throw notFound();
  if (work.version !== version) {
    throw new AppError(
      "conflict",
      "这个作品刚被其他人改过，这次没有保存。您填写的内容还在，请先复制需要保留的部分，再刷新页面核对。",
    );
  }
  return work;
}

type Outcome = {
  action: AuditAction;
  changes: Record<string, unknown>;
  /** reject：不符合发布条件时不保存；takeDown：保存并撤下 */
  ifUnpublishable: "reject" | "takeDown";
  values?: Partial<typeof works.$inferInsert>;
};

/** 每次保存的收尾：更新版本、核对发布条件、写审计、安排刷新缓存。 */
async function finish(
  tx: Transaction,
  actor: Actor,
  workId: string,
  ip: string,
  { action, changes, ifUnpublishable, values }: Outcome,
): Promise<WorkChange> {
  const [work] = await tx
    .update(works)
    .set({ ...values, version: sql`${works.version} + 1` })
    .where(eq(works.id, workId))
    .returning({ slug: works.slug, previousSlugs: works.previousSlugs, isPublished: works.isPublished });
  const { slug, previousSlugs, isPublished } = work!;
  const problems = isPublished ? publishProblems(await readPublishFacts(tx, workId)) : [];
  if (problems.length > 0) {
    if (ifUnpublishable === "reject") {
      throw new AppError(
        "conflict",
        `${action === "work.published" ? "还不能发布" : "这个作品已经发布，这样改会不符合发布条件，没有保存"}：${problems.join("；")}。`,
      );
    }
    await tx.update(works).set({ isPublished: false }).where(eq(works.id, workId));
  }
  await recordAudit(tx, {
    actorId: actor.userId,
    action,
    objectType: "work",
    objectId: workId,
    changes: { ...changes, ...(problems.length > 0 && { takenDown: problems }) },
    ip,
  });
  const tags = [cacheTags.works, ...[slug, ...previousSlugs].map(cacheTags.work)];
  // 页面会立即刷新；再排一个任务，防止保存后、刷新前网站恰好重启
  await enqueue(tx, "cacheRefresh", { tags });
  return { workId, tags, takenDown: problems };
}

async function assertSlugFree(tx: Transaction, slug: string, workId: string): Promise<void> {
  const [taken] = await tx
    .select({ title: works.title })
    .from(works)
    .where(and(ne(works.id, workId), or(eq(works.slug, slug), arrayContains(works.previousSlugs, [slug]))))
    .limit(1);
  if (taken) throw new AppError("conflict", `网址标识“${slug}”已经被作品“${taken.title}”使用，请换一个。`);
}

/** 新增作品，或修改作品资料。 */
export async function saveWorkInfo(actor: Actor, input: WorkInfoInput, ip: string): Promise<WorkChange> {
  authorize(actor, "content.manage");
  const { work: target, deliverables, featured, location, year, clientName, ...fields } = input;
  const values = {
    ...fields,
    deliverableList: deliverables,
    isFeatured: featured,
    location: location ?? null,
    year: year ?? null,
    clientName: clientName ?? null,
  };
  return getDb().transaction(async (tx) => {
    const workId = target?.workId ?? randomUUID();
    if (!target) {
      await assertSlugFree(tx, input.slug, workId);
      await tx.insert(works).values({ id: workId, ...values, version: 0 });
      return finish(tx, actor, workId, ip, {
        action: "work.created",
        changes: { slug: input.slug, title: input.title, type: input.type },
        ifUnpublishable: "reject",
      });
    }
    const before = await lockWork(tx, target);
    await assertSlugFree(tx, input.slug, workId);
    if (input.type === "design_work") {
      const [records] = await tx
        .select({ total: count() })
        .from(workAuthorizations)
        .where(eq(workAuthorizations.workId, workId));
      if (records!.total > 0) {
        throw new AppError("conflict", "设计作品没有授权方。要改成设计作品，请先删除授权记录。");
      }
    }
    // 换了标识时，旧网址自动跳转到新的
    const previousSlugs = [...new Set([before.slug, ...before.previousSlugs])].filter(
      (slug) => slug !== input.slug,
    );
    return finish(tx, actor, workId, ip, {
      action: "work.updated",
      changes: { section: "info", slug: input.slug, title: input.title, type: input.type },
      ifUnpublishable: "reject",
      values: { ...values, previousSlugs },
    });
  });
}

/** 保存全部素材和方案册。素材的先后就是官网上的顺序。 */
export async function saveWorkAssets(
  actor: Actor,
  { workId, version, assets, brochureFileId }: WorkAssetsInput,
  ip: string,
): Promise<WorkChange> {
  authorize(actor, "content.manage");
  const images = await getPublicImages(assets.map(({ fileId }) => fileId));
  return getDb().transaction(async (tx) => {
    const work = await lockWork(tx, { workId, version });
    const problem = assetProblems(work.type, assets)[0];
    if (problem) {
      const where = problem.index === null ? "" : `第 ${problem.index + 1} 个素材：`;
      throw new AppError("invalid_input", `${where}${problem.message}。`);
    }
    if (hasForbiddenPlaceholder(assets)) throw new AppError("invalid_input", `${placeholderProblem}。`);

    const existing = await tx.select().from(workAssets).where(eq(workAssets.workId, workId));
    const byFile = new Map(existing.map((row) => [row.fileId, row]));
    const owner = { type: "work", id: workId };
    const added = assets.filter(({ fileId }) => !byFile.has(fileId));
    for (const scene of ["workAsset", "workDrawing"] as const) {
      const fileIds = added.filter(({ type }) => assetScene(type) === scene).map(({ fileId }) => fileId);
      await claimFiles(tx, actor, { fileIds, scene, owner });
    }
    for (const { fileId, type } of assets) {
      const before = byFile.get(fileId);
      if (before && isDrawing(before.deliverableType) !== isDrawing(type)) {
        throw new AppError("invalid_input", "图纸和效果图的处理方式不同，要换类型请删除后重新上传。");
      }
    }
    if (added.some(({ fileId }) => !images.has(fileId))) {
      throw new AppError("invalid_input", "素材只能用 JPG、PNG、WebP 图片，请移除其他格式的文件。");
    }
    if (brochureFileId && brochureFileId !== work.brochureFileId) {
      await claimFiles(tx, actor, { fileIds: [brochureFileId], scene: "workBrochure", owner });
    }

    await tx.delete(workAssets).where(eq(workAssets.workId, workId));
    if (assets.length > 0) {
      await tx.insert(workAssets).values(
        assets.map((asset, index) => {
          // 之前审核过的文件，保留原来的审核人和时间
          const before = byFile.get(asset.fileId);
          const kept = before?.reviewedAt ? before : null;
          return {
            workId,
            deliverableType: asset.type,
            placement: asset.placement satisfies keyof typeof assetPlacements | undefined,
            fileId: asset.fileId,
            drawingNumber: asset.drawingNumber || null,
            drawingTitle: asset.title || null,
            caption: asset.caption || null,
            altText: asset.alt,
            sortOrder: index,
            source: asset.source,
            licenseNote: asset.license,
            isAiGenerated: asset.aiGenerated,
            ...(asset.reviewed && {
              reviewedBy: kept ? kept.reviewedBy : actor.userId,
              reviewedAt: kept ? kept.reviewedAt : sql`now()`,
            }),
          };
        }),
      );
    }
    return finish(tx, actor, workId, ip, {
      action: "work.updated",
      changes: { section: "assets", assets: assets.length, added: added.length },
      ifUnpublishable: "reject",
      values: { brochureFileId },
    });
  });
}

export async function saveWorkAuthorizations(
  actor: Actor,
  { workId, version, authorizations }: WorkAuthorizationsInput,
  ip: string,
): Promise<WorkChange> {
  authorize(actor, "content.manage");
  return getDb().transaction(async (tx) => {
    const work = await lockWork(tx, { workId, version });
    if (work.type === "design_work" && authorizations.length > 0) {
      throw new AppError("invalid_input", "设计作品没有授权方，不需要授权记录。");
    }
    const existing = await tx
      .select({ fileId: workAuthorizations.fileId })
      .from(workAuthorizations)
      .where(eq(workAuthorizations.workId, workId));
    const known = new Set(existing.map(({ fileId }) => fileId));
    await claimFiles(tx, actor, {
      fileIds: authorizations.flatMap(({ fileId }) => (fileId && !known.has(fileId) ? [fileId] : [])),
      scene: "contractVoucher",
      owner: { type: "work", id: workId },
    });
    await tx.delete(workAuthorizations).where(eq(workAuthorizations.workId, workId));
    if (authorizations.length > 0) {
      await tx
        .insert(workAuthorizations)
        .values(
          authorizations.map((item) => ({ ...item, workId, validUntil: item.validUntil ?? null })),
        );
    }
    return finish(tx, actor, workId, ip, {
      action: "work.updated",
      changes: { section: "authorizations", authorizations: authorizations.length },
      ifUnpublishable: "takeDown",
    });
  });
}

/** 每次评分新增一行，以最新一次为准。 */
export async function addWorkScore(
  actor: Actor,
  { workId, version, score: { comment, ...score } }: WorkScoreInput,
  ip: string,
): Promise<WorkChange> {
  authorize(actor, "content.manage");
  return getDb().transaction(async (tx) => {
    await lockWork(tx, { workId, version });
    await tx.insert(workScores).values({ workId, ...score, comment: comment || null, reviewerId: actor.userId });
    return finish(tx, actor, workId, ip, {
      action: "work.scored",
      changes: score,
      ifUnpublishable: "takeDown",
    });
  });
}

/** 发布或撤下。不满足条件时说明全部原因（handoff 9.10、R6-T10）。 */
export async function setWorkPublished(
  actor: Actor,
  { workId, version, publish }: WorkPublishInput,
  ip: string,
): Promise<WorkChange> {
  authorize(actor, "content.manage");
  return getDb().transaction(async (tx) => {
    await lockWork(tx, { workId, version });
    return finish(tx, actor, workId, ip, {
      action: publish ? "work.published" : "work.unpublished",
      changes: {},
      ifUnpublishable: "reject",
      values: { isPublished: publish },
    });
  });
}
