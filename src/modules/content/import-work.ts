import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { and, arrayOverlaps, count, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  assetMinLongSide,
  assetPlacements,
  deliverableTypes,
  drawingTypes,
  workScoreItems,
} from "@/config/business";
import { cacheTags } from "@/config/cache";
import { getEnv } from "@/config/env";
import { uploadPolicy, type UploadScene } from "@/config/upload";
import { files, users, workAssets, workAuthorizations, works, workScores } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { ingestFile, inspectImage, publicImageFile } from "@/modules/file";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { enqueue } from "@/server/jobs";
import { publishProblems, workManifestSchema, type PublishFacts, type WorkManifest } from "./work-rules";
import { assetFile, hasValidAuthorization } from "./work-visibility";

/** 每个作品一个文件夹，里面放这个文件和素材。 */
export const MANIFEST_NAME = "work.json";
/** 素材来源或授权里出现这些字样的是占位内容，正式环境拒绝录入（handoff 9.9 第 6 条）。 */
const PLACEHOLDER = /占位|演示/;

export type PreparedWork = {
  /** 报错时用来指明是哪个作品 */
  folder: string;
  manifest: WorkManifest;
  /** 不影响录入，但要留意的问题 */
  warnings: string[];
  /** 把 work.json 里的相对路径换成实际路径 */
  pathOf: (file: string) => string;
};

const invalid = (folder: string, problems: readonly string[]) =>
  new AppError("invalid_input", [`${folder}：`, ...problems.map((item) => `  - ${item}`)].join("\n"));

const isDrawing = (type: keyof typeof deliverableTypes) => drawingTypes.includes(type);

/** 读取并检查一个作品文件夹，不写入任何内容。root 是素材允许存放的最外层目录。 */
async function prepareWork(root: string, folder: string): Promise<PreparedWork> {
  const directory = join(root, folder);
  let content: unknown;
  try {
    content = JSON.parse(await readFile(join(directory, MANIFEST_NAME), "utf8"));
  } catch (error) {
    const reason = error instanceof SyntaxError ? `不是有效的 JSON（${error.message}）` : "无法读取";
    throw invalid(folder, [`${MANIFEST_NAME} ${reason}`]);
  }
  const parsed = workManifestSchema.safeParse(content);
  if (!parsed.success) {
    throw invalid(
      folder,
      parsed.error.issues.map(({ code, path, message, ...rest }) => {
        const unknown = code === "unrecognized_keys" && "keys" in rest ? (rest.keys as string[]) : null;
        return `${path.join(".") || "整体"}：${unknown ? `没有这些栏目 ${unknown.join("、")}` : message}`;
      }),
    );
  }
  const manifest = parsed.data;
  const base = realpathSync(root);
  const pathOf = (file: string) => resolve(directory, file);
  const problems: string[] = [];
  const warnings: string[] = [];

  const referenced = [
    ...manifest.assets.map(({ file }) => file),
    ...manifest.authorizations.flatMap(({ file }) => file ?? []),
    ...(manifest.brochure ? [manifest.brochure] : []),
  ];
  for (const file of new Set(referenced)) {
    const path = pathOf(file);
    if (!existsSync(path)) problems.push(`找不到文件 ${file}`);
    // 解析符号链接之后再比较，防止把目录外的文件公开出去
    else if (relative(base, realpathSync(path)).split(sep)[0] === "..") {
      problems.push(`文件必须放在录入目录里：${file}`);
    }
  }
  if (getEnv().APP_ENV === "production") {
    const placeholders = manifest.assets.filter(({ source, license }) => PLACEHOLDER.test(source + license));
    if (placeholders.length > 0) problems.push("含有占位或演示素材，不能进入正式环境");
  }
  if (problems.length > 0) throw invalid(folder, problems);

  for (const { file, type, aiGenerated } of manifest.assets) {
    if (aiGenerated) warnings.push(`${file} 是 AI 生成的图片，页面会显示标识；作品展示原则上不使用`);
    const info = await inspectImage(pathOf(file));
    if (!info) continue; // 不是图片或已损坏，录入时会拒绝并说明原因
    const minimum = isDrawing(type) ? assetMinLongSide.drawing : assetMinLongSide.rendering;
    const longSide = Math.max(info.width, info.height);
    if (longSide < minimum) warnings.push(`${file} 长边只有 ${longSide} 像素，要求不低于 ${minimum}`);
  }
  return { folder, manifest, warnings, pathOf };
}

/** 审核人必须是在职的管理员：素材审核和评分都记在这个人名下。 */
export async function findReviewer(email: string): Promise<string> {
  const [user] = await getDb()
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.email, email.trim().toLowerCase()), eq(users.role, "admin"), isNull(users.disabledAt)));
  if (!user) throw new AppError("invalid_input", `没有找到在职的管理员 ${email}`);
  return user.id;
}

/** 同一次录入里，几个作品共用的文件只上传一次。 */
export type UploadedFiles = Map<string, Promise<string>>;

/**
 * 录入一个作品。先上传全部文件，再在一个事务里替换内容：
 * 中途失败时原来的内容不受影响，重新执行即可。要求发布但不满足条件时整体不生效。
 */
export async function importWork(
  { folder, manifest, pathOf }: PreparedWork,
  { reviewerId, uploaded = new Map() }: { reviewerId: string; uploaded?: UploadedFiles },
): Promise<{ created: boolean; published: boolean }> {
  const slugs = [manifest.slug, ...manifest.previousSlugs];
  const existing = await getDb()
    .select({ id: works.id })
    .from(works)
    .where(or(inArray(works.slug, slugs), arrayOverlaps(works.previousSlugs, slugs)));
  if (existing.length > 1) throw invalid(folder, ["网址标识与其他作品重复，请核对 slug 和 previousSlugs"]);
  const workId = existing[0]?.id ?? randomUUID();

  const upload = (file: string, scene: UploadScene) => {
    const path = pathOf(file);
    const key = `${scene}:${path}`;
    let pending = uploaded.get(key);
    if (!pending) {
      pending = ingestFile({ path, scene, owner: { type: "work", id: workId }, uploadedBy: reviewerId });
      uploaded.set(key, pending);
    }
    return pending;
  };

  try {
    const assetFiles = await inBatches(manifest.assets, uploadPolicy.imageJobConcurrency, ({ file, type }) =>
      upload(file, isDrawing(type) ? "workDrawing" : "workAsset"),
    );
    const brochureFileId = manifest.brochure ? await upload(manifest.brochure, "workBrochure") : null;
    const authorizationFiles = await inBatches(manifest.authorizations, 1, async ({ file }) =>
      file ? upload(file, "contractVoucher") : null,
    );
    await getDb().transaction((tx) =>
      save(tx, { workId, manifest, reviewerId, assetFiles, brochureFileId, authorizationFiles }),
    );
  } catch (error) {
    if (error instanceof AppError) throw invalid(folder, error.message.split("\n"));
    throw error;
  }
  return { created: existing.length === 0, published: manifest.publish };
}

async function inBatches<T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>) {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    results.push(...(await Promise.all(items.slice(i, i + size).map(run))));
  }
  return results;
}

async function save(
  tx: Transaction,
  { workId, manifest, reviewerId, assetFiles, brochureFileId, authorizationFiles }: {
    workId: string;
    manifest: WorkManifest;
    reviewerId: string;
    assetFiles: string[];
    brochureFileId: string | null;
    authorizationFiles: (string | null)[];
  },
): Promise<void> {
  const [before] = await tx
    .select({ slug: works.slug, previousSlugs: works.previousSlugs })
    .from(works)
    .where(eq(works.id, workId))
    .for("update");
  // 换了标识时，旧网址自动保留跳转
  const previousSlugs = [
    ...new Set([...manifest.previousSlugs, ...(before ? [before.slug, ...before.previousSlugs] : [])]),
  ].filter((slug) => slug !== manifest.slug);

  const values = {
    slug: manifest.slug,
    previousSlugs,
    title: manifest.title,
    type: manifest.type,
    buildingType: manifest.buildingType,
    summary: manifest.summary,
    body: manifest.body,
    designPoints: manifest.designPoints,
    scale: manifest.scale,
    facadeMaterials: manifest.facadeMaterials,
    designScope: manifest.designScope,
    colorTemperature: manifest.colorTemperature,
    scenes: manifest.scenes,
    deliverableList: manifest.deliverables,
    brochureFileId,
    location: manifest.location ?? null,
    year: manifest.year ?? null,
    clientName: manifest.clientName ?? null,
    isPublished: manifest.publish,
    isFeatured: manifest.featured,
    sortOrder: manifest.sortOrder,
    deletedAt: null,
  };
  await tx
    .insert(works)
    .values({ id: workId, ...values })
    .onConflictDoUpdate({
      target: works.id,
      set: { ...values, version: sql`${works.version} + 1`, updatedAt: sql`now()` },
    });

  await tx.delete(workAssets).where(eq(workAssets.workId, workId));
  if (manifest.assets.length > 0) {
    await tx.insert(workAssets).values(
      manifest.assets.map((asset, index) => ({
        workId,
        deliverableType: asset.type,
        placement: asset.placement,
        fileId: assetFiles[index]!,
        drawingNumber: asset.drawingNumber || null,
        drawingTitle: asset.title || null,
        caption: asset.caption || null,
        altText: asset.alt,
        sortOrder: index,
        source: asset.source,
        licenseNote: asset.license,
        isAiGenerated: asset.aiGenerated,
        ...(asset.reviewed && { reviewedBy: reviewerId, reviewedAt: sql`now()` }),
      })),
    );
  }

  await tx.delete(workAuthorizations).where(eq(workAuthorizations.workId, workId));
  if (manifest.authorizations.length > 0) {
    await tx.insert(workAuthorizations).values(
      manifest.authorizations.map(({ licensor, scope, validFrom, validUntil }, index) => ({
        workId,
        licensor,
        scope,
        validFrom,
        validUntil: validUntil ?? null,
        fileId: authorizationFiles[index] ?? null,
      })),
    );
  }
  if (manifest.score) {
    const { comment, ...scores } = manifest.score;
    await tx.insert(workScores).values({ workId, ...scores, comment: comment || null, reviewerId });
  }

  if (manifest.publish) {
    const problems = publishProblems(await readPublishFacts(tx, workId));
    if (problems.length > 0) throw new AppError("conflict", ["不能发布", ...problems].join("\n"));
  }
  await recordAudit(tx, {
    actorId: reviewerId,
    action: "work.imported",
    objectType: "work",
    objectId: workId,
    changes: {
      slug: manifest.slug,
      type: manifest.type,
      published: manifest.publish,
      assets: manifest.assets.length,
      authorizations: manifest.authorizations.length,
    },
  });
  await enqueue(tx, "cacheRefresh", {
    tags: [cacheTags.works, ...[manifest.slug, ...previousSlugs].map(cacheTags.work)],
  });
}

/** 发布前核对的事实，全部以数据库为准。R6 的后台发布也用它。 */
export async function readPublishFacts(tx: Transaction, workId: string): Promise<PublishFacts> {
  const [work] = await tx
    .select({ type: works.type, isAuthorized: sql<boolean>`${hasValidAuthorization()}` })
    .from(works)
    .where(eq(works.id, workId));
  const [assets] = await tx
    .select({
      total: count(),
      reviewed: count(workAssets.reviewedAt),
      usable: sql<number>`count(*) filter (where ${publicImageFile()})`.mapWith(Number),
    })
    .from(workAssets)
    .leftJoin(files, assetFile)
    .where(eq(workAssets.workId, workId));
  const covers = await tx
    .select({ id: workAssets.id })
    .from(workAssets)
    .where(
      and(
        eq(workAssets.workId, workId),
        eq(workAssets.placement, "cover" satisfies keyof typeof assetPlacements),
        isNotNull(workAssets.fileId),
      ),
    );
  const [latest] = await tx
    .select()
    .from(workScores)
    .where(eq(workScores.workId, workId))
    .orderBy(desc(workScores.createdAt))
    .limit(1);
  return {
    type: work!.type,
    isAuthorized: work!.isAuthorized,
    hasCover: covers.length > 0,
    unreviewedAssets: assets!.total - assets!.reviewed,
    brokenAssets: assets!.total - assets!.usable,
    score: latest
      ? (Object.fromEntries(
          Object.keys(workScoreItems).map((key) => [key, latest[key as keyof typeof workScoreItems]]),
        ) as PublishFacts["score"])
      : null,
  };
}

/**
 * 检查目录下的全部作品，每个子文件夹一个；以“_”开头的放共用素材，不当作作品。
 * 有任何一个不合格就全部不录入，并一次列出所有问题。
 */
export async function prepareWorks(root: string): Promise<PreparedWork[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => {
    throw new AppError("invalid_input", `找不到目录 ${root}`);
  });
  const folders = entries
    .filter((entry) => entry.isDirectory() && !/^[._]/.test(entry.name))
    .map(({ name }) => name)
    .sort();
  if (folders.length === 0) throw new AppError("invalid_input", `${root} 里没有作品文件夹`);

  const prepared: PreparedWork[] = [];
  const problems: string[] = [];
  for (const folder of folders) {
    try {
      prepared.push(await prepareWork(root, folder));
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      problems.push(error.message);
    }
  }
  if (problems.length > 0) throw new AppError("invalid_input", problems.join("\n"));
  return prepared;
}
