import { and, arrayContains, asc, count, desc, eq, exists, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import {
  buildingTypes,
  deliverableTypes,
  homeWorks,
  type assetPlacements,
  type workTypes,
} from "@/config/business";
import { listLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import { files, workAssets, works, type DeliverableLine } from "@/db/schema";
import { getPublicImages, publicImageFile, type PublicImage } from "@/modules/file";
import { authorize, type Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { assetFile, isPublicAsset, isPublicWork } from "./work-visibility";

export type BuildingType = keyof typeof buildingTypes;
export type DeliverableType = keyof typeof deliverableTypes;

/** 首页和列表的卡片。不含“设计作品”这一类型：它只在详情页参数表显示（handoff R5-05）。 */
export type WorkCardData = {
  slug: string;
  title: string;
  buildingType: BuildingType;
  summary: string;
  /** 真实项目，卡片可标“已交付” */
  delivered: boolean;
  image: PublicImage;
};

const isReal = eq(works.type, "real_project");
/** 真实项目排在最前，其余按后台设定的顺序。 */
const displayOrder = () => [desc(isReal), asc(works.sortOrder), asc(works.createdAt), asc(works.id)];

const cardFields = {
  slug: works.slug,
  title: works.title,
  buildingType: works.buildingType,
  summary: works.summary,
  delivered: sql<boolean>`${isReal}`,
  fileId: files.id,
};

/** 可以公开、且主效果图可用的作品。 */
const publicCards = (condition?: SQL) =>
  getDb()
    .select(cardFields)
    .from(works)
    .innerJoin(workAssets, and(eq(workAssets.workId, works.id), eq(workAssets.placement, "cover")))
    .innerJoin(files, assetFile)
    .where(and(isPublicWork(), isPublicAsset(), condition));

async function withImages<T extends { fileId: string }>(rows: readonly T[]) {
  const images = await getPublicImages(rows.map(({ fileId }) => fileId));
  return rows.flatMap(({ fileId, ...row }) => {
    const image = images.get(fileId);
    return image ? [{ ...row, image }] : [];
  });
}

/** 列表页的网址参数，非法值回退到默认值。 */
export const workListSchema = z.object({
  building: z.enum(Object.keys(buildingTypes) as [BuildingType]).optional().catch(undefined),
  deliverable: z.enum(Object.keys(deliverableTypes) as [DeliverableType]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type WorkListQuery = z.output<typeof workListSchema>;

/** 作品有没有某类可公开的成果。子查询里的同名表是它自己的，只有 works 指向外层。 */
const hasDeliverable = (type: DeliverableType): SQL =>
  exists(
    getDb()
      .select({ one: sql`1` })
      .from(workAssets)
      .innerJoin(files, assetFile)
      .where(
        and(eq(workAssets.workId, works.id), eq(workAssets.deliverableType, type), isPublicAsset()),
      ),
  );

export async function listWorks({ building, deliverable, page }: WorkListQuery) {
  const condition = and(
    building && eq(works.buildingType, building),
    deliverable && hasDeliverable(deliverable),
  );
  const [[total], rows] = await Promise.all([
    getDb().select({ value: count() }).from(publicCards(condition).as("cards")),
    publicCards(condition)
      .orderBy(...displayOrder())
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return {
    items: (await withImages(rows)) satisfies WorkCardData[],
    pageCount: Math.ceil(total!.value / listLimits.pageSize),
  };
}

/** 现有作品用到的建筑类型和成果类型，筛选条件只列有内容的。 */
export async function listWorkFacets(): Promise<{
  buildings: BuildingType[];
  deliverables: DeliverableType[];
}> {
  const db = getDb();
  const [buildings, deliverables] = await Promise.all([
    db.selectDistinct({ value: works.buildingType }).from(works).where(isPublicWork()),
    db
      .selectDistinct({ value: workAssets.deliverableType })
      .from(works)
      .innerJoin(workAssets, eq(workAssets.workId, works.id))
      .innerJoin(files, assetFile)
      .where(and(isPublicWork(), isPublicAsset())),
  ]);
  const pick = <K extends string>(all: Record<K, string>, used: { value: K }[]) =>
    (Object.keys(all) as K[]).filter((key) => used.some(({ value }) => value === key));
  return {
    buildings: pick(buildingTypes, buildings),
    deliverables: pick(deliverableTypes, deliverables),
  };
}

export type HomeWorks = {
  /** 真实项目够多时拆成两组：main 只放真实项目，more 放其余作品 */
  split: boolean;
  main: WorkCardData[];
  more: WorkCardData[];
};

/** 首页作品区的分组规则（handoff 9.3）。cards 已按真实项目优先排好。 */
export function groupHomeWorks(cards: readonly WorkCardData[]): HomeWorks {
  const delivered = cards.filter((card) => card.delivered);
  const others = cards.filter((card) => !card.delivered);
  if (delivered.length < homeWorks.splitFrom) {
    return { split: false, main: cards.slice(0, homeWorks.maxPerGroup), more: [] };
  }
  return {
    split: true,
    main: delivered.slice(0, homeWorks.maxPerGroup),
    more: others.slice(0, homeWorks.maxPerGroup),
  };
}

/** 首页需要的全部作品内容。真实项目自动入选，设计作品只取标为精选的。 */
export async function getHomeWorks() {
  const { maxPerGroup } = homeWorks;
  const top = (condition?: SQL) =>
    publicCards(condition).orderBy(...displayOrder()).limit(maxPerGroup);
  const [delivered, others] = await Promise.all([
    top(isReal),
    top(and(eq(works.type, "design_work"), eq(works.isFeatured, true))),
  ]);
  const groups = groupHomeWorks(await withImages([...delivered, ...others]));
  const [day, hero, samples] = await Promise.all([
    placedImage("cover_day", groups.main[0]?.slug),
    placedImage("home_hero"),
    listDeliverableSamples(),
  ]);
  return { ...groups, leadDay: day, hero: hero ?? groups.main[0]?.image ?? null, samples };
}

/** 固定位置上的一张图：指定作品的，或排在最前的作品的。 */
async function placedImage(
  placement: keyof typeof assetPlacements,
  slug?: string,
): Promise<PublicImage | null> {
  if (placement === "cover_day" && !slug) return null;
  const rows = await getDb()
    .select({ fileId: files.id })
    .from(works)
    .innerJoin(workAssets, and(eq(workAssets.workId, works.id), eq(workAssets.placement, placement)))
    .innerJoin(files, assetFile)
    .where(and(isPublicWork(), isPublicAsset(), slug ? eq(works.slug, slug) : undefined))
    .orderBy(...displayOrder())
    .limit(1);
  return (await withImages(rows))[0]?.image ?? null;
}

/** 每类成果取一张，首页“交付成果”用。AI 生成的不用，那里没有标识的位置。 */
async function listDeliverableSamples() {
  const rows = await getDb()
    .selectDistinctOn([workAssets.deliverableType], {
      type: workAssets.deliverableType,
      alt: workAssets.altText,
      fileId: files.id,
    })
    .from(works)
    .innerJoin(workAssets, eq(workAssets.workId, works.id))
    .innerJoin(files, assetFile)
    .where(
      and(
        isPublicWork(),
        isPublicAsset(),
        eq(workAssets.isAiGenerated, false),
        or(isNull(workAssets.placement), eq(workAssets.placement, "cover")),
      ),
    )
    .orderBy(asc(workAssets.deliverableType), ...displayOrder(), asc(workAssets.sortOrder));
  return withImages(rows);
}

export type WorkAsset = {
  id: string;
  type: DeliverableType;
  drawingNumber: string | null;
  title: string | null;
  caption: string | null;
  alt: string;
  isAiGenerated: boolean;
  image: PublicImage;
};

export type WorkDetail = Omit<WorkCardData, "delivered" | "image"> & {
  type: keyof typeof workTypes;
  body: string;
  designPoints: string[];
  scale: string;
  facadeMaterials: string;
  designScope: string;
  colorTemperature: string;
  scenes: string[];
  deliverableList: DeliverableLine[];
  /** 只有真实项目才有 */
  location: string | null;
  year: number | null;
  clientName: string | null;
  updatedAt: string;
  cover: WorkAsset;
  coverDay: WorkAsset | null;
  /** 成果图集，不含只用于对比和首页的图 */
  gallery: WorkAsset[];
};

export const getWork = (slug: string): Promise<WorkDetail | null> =>
  loadWork(and(eq(works.slug, slug), isPublicWork())!, isPublicAsset());

/** 发布前预览：包括没有发布的作品和没有审核的素材。结果不得缓存，只能在后台显示（R6-09）。 */
export async function previewWork(actor: Actor, workId: string): Promise<WorkDetail | null> {
  authorize(actor, "content.manage");
  const target = and(eq(works.id, workId), isNull(works.deletedAt))!;
  const [exists] = await getDb().select({ id: works.id }).from(works).where(target);
  if (!exists) throw new AppError("not_found", messages.targetNotFound);
  return loadWork(target, publicImageFile());
}

async function loadWork(condition: SQL, assetCondition: SQL): Promise<WorkDetail | null> {
  const db = getDb();
  const [work] = await db.select().from(works).where(condition);
  if (!work) return null;
  const rows = await db
    .select({
      id: workAssets.id,
      type: workAssets.deliverableType,
      placement: workAssets.placement,
      drawingNumber: workAssets.drawingNumber,
      title: workAssets.drawingTitle,
      caption: workAssets.caption,
      alt: workAssets.altText,
      isAiGenerated: workAssets.isAiGenerated,
      fileId: files.id,
    })
    .from(workAssets)
    .innerJoin(files, assetFile)
    .where(and(eq(workAssets.workId, work.id), assetCondition))
    .orderBy(asc(workAssets.sortOrder), asc(workAssets.id));
  const assets = (await withImages(rows)).map(({ placement, ...asset }) => ({ placement, asset }));
  const placed = (name: keyof typeof assetPlacements) =>
    assets.find(({ placement }) => placement === name)?.asset ?? null;
  const cover = placed("cover");
  if (!cover) return null;
  return {
    slug: work.slug,
    title: work.title,
    buildingType: work.buildingType,
    summary: work.summary,
    type: work.type,
    body: work.body,
    designPoints: work.designPoints,
    scale: work.scale,
    facadeMaterials: work.facadeMaterials,
    designScope: work.designScope,
    colorTemperature: work.colorTemperature,
    scenes: work.scenes,
    deliverableList: work.deliverableList,
    location: work.location,
    year: work.year,
    clientName: work.clientName,
    updatedAt: work.updatedAt.toISOString(),
    cover,
    coverDay: placed("cover_day"),
    gallery: assets
      .filter(({ placement }) => placement === null || placement === "cover")
      .map(({ asset }) => asset),
  };
}

/** 全部可公开作品的网址标识和更新时间，用于站点地图和预先生成页面。 */
export async function listPublicWorkSlugs(): Promise<{ slug: string; updatedAt: string }[]> {
  const rows = await getDb()
    .select({ slug: works.slug, updatedAt: works.updatedAt })
    .from(works)
    .where(isPublicWork())
    .orderBy(...displayOrder());
  return rows.map(({ slug, updatedAt }) => ({ slug, updatedAt: updatedAt.toISOString() }));
}

export type PageLookup = "found" | "missing" | { movedTo: string };

/** 作品网址是否有效；改过标识的给出现在的（handoff 8.3）。 */
export async function lookUpWork(slug: string): Promise<PageLookup> {
  const rows = await getDb()
    .select({ slug: works.slug })
    .from(works)
    .where(and(or(eq(works.slug, slug), arrayContains(works.previousSlugs, [slug])), isPublicWork()));
  if (rows.some((row) => row.slug === slug)) return "found";
  return rows[0] ? { movedTo: rows[0].slug } : "missing";
}
