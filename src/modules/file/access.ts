import { and, eq, exists, isNotNull, isNull, like, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { Ability } from "@/config/permissions";
import { uploadScenes, type UploadScene } from "@/config/upload";
import {
  contractFiles,
  contracts,
  deliverableFiles,
  deliverables,
  deliverableVersions,
  fileDerivatives,
  files,
  inquiries,
  invoices,
  projects,
  quotes,
} from "@/db/schema";
import { getDb } from "@/server/db";
import { can, deny, participates, scopeOf, type Actor } from "@/modules/identity";
import { isApprovedVersion, isProjectOpen } from "./release";

/**
 * 没有登录、凭上传许可操作的人（handoff R6-03）。许可只对应一个业务对象，由业务模块核对后给出；
 * 能操作的只有这个对象名下、同样没有登录时上传的文件。
 */
export type PermitHolder = { permit: { ownerType: "inquiry"; ownerId: string } };
export type Uploader = Actor | PermitHolder;

/** 上传人自己的文件，直接带进数据库查询。 */
export const uploadedByMe = (uploader: Uploader): SQL =>
  "permit" in uploader
    ? and(
        isNull(files.uploadedBy),
        eq(files.ownerType, uploader.permit.ownerType),
        eq(files.ownerId, uploader.permit.ownerId),
      )!
    : eq(files.uploadedBy, uploader.userId);

/** 每种用途由哪项权限决定能否上传、能否查看（handoff 12.2）。 */
const sceneAbilities: Record<UploadScene, { upload: readonly Ability[]; view: Ability }> = {
  inquiryAttachment: {
    upload: ["inquiry.submit", "inquiry.createForCustomer"],
    view: "inquiry.view",
  },
  deliverablePreview: { upload: ["deliverable.upload"], view: "project.view" },
  deliverableFinal: { upload: ["deliverable.upload"], view: "project.view" },
  workAsset: { upload: ["content.manage"], view: "content.manage" },
  workDrawing: { upload: ["content.manage"], view: "content.manage" },
  workBrochure: { upload: ["content.manage"], view: "content.manage" },
  contractVoucher: { upload: ["finance.manage"], view: "finance.view" },
  // 由系统生成，谁都不能上传
  quotePdf: { upload: [], view: "quote.view" },
};

/**
 * 能不能为某种用途上传到自己的表单里。文件先归上传人自己，所以按 own 判断。
 * 设计师的成果文件直接传到成果名下，由 project 模块核对是不是项目成员，不走这里。
 */
export function authorizeUpload(actor: Actor, scene: UploadScene): void {
  if (!canUpload(actor, scene)) deny(actor, sceneAbilities[scene].upload[0] ?? sceneAbilities[scene].view);
}

const canUpload = (actor: Actor, scene: UploadScene) =>
  sceneAbilities[scene].upload.some((ability) => can(actor, ability, { own: true }));

/** 当前用户可以上传的用途，页面据此显示上传入口。 */
export const uploadableScenes = (actor: Actor): UploadScene[] =>
  (Object.keys(uploadScenes) as UploadScene[]).filter((scene) => canUpload(actor, scene));

/** 自己询单名下的附件，包括登录前上传的。 */
const inMyInquiry = (actor: Actor): SQL =>
  exists(
    getDb()
      .select({ one: sql`1` })
      .from(inquiries)
      .where(
        and(
          eq(files.ownerType, "inquiry"),
          eq(inquiries.id, files.ownerId),
          eq(inquiries.customerId, actor.userId),
          isNull(inquiries.deletedAt),
        ),
      ),
  );

/** 发给自己的报价单。 */
const inMyQuote = (actor: Actor): SQL =>
  exists(
    getDb()
      .select({ one: sql`1` })
      .from(quotes)
      .innerJoin(inquiries, eq(inquiries.id, quotes.inquiryId))
      .where(
        and(
          eq(quotes.pdfFileId, files.id),
          notInArray(quotes.status, ["draft", "voided"]),
          eq(inquiries.customerId, actor.userId),
          isNull(inquiries.deletedAt),
        ),
      ),
  );

/** 符合条件的项目里的成果文件。 */
export const inDeliverable = (condition: SQL): SQL =>
  exists(
    getDb()
      .select({ one: sql`1` })
      .from(deliverableFiles)
      .innerJoin(deliverableVersions, eq(deliverableVersions.id, deliverableFiles.versionId))
      .innerJoin(deliverables, eq(deliverables.id, deliverableVersions.deliverableId))
      .innerJoin(projects, eq(projects.id, deliverables.projectId))
      .where(and(eq(deliverableFiles.fileId, files.id), isNull(projects.deletedAt), condition)),
  );

/** 自己项目里已经提交审核的成果。还在准备的版本客户看不到。 */
export const submittedToMe = (actor: Actor): SQL =>
  inDeliverable(
    and(eq(projects.customerId, actor.userId), isNotNull(deliverableVersions.submittedAt))!,
  );

/** 自己项目里已经开放的正式版（handoff 10.6）。 */
const releasedToMe = (actor: Actor): SQL =>
  inDeliverable(and(eq(projects.customerId, actor.userId), isApprovedVersion(), isProjectOpen())!);

/** 自己项目的合同扫描件和已开具的发票。收款凭证、线下确认的凭证是内部资料，不在其中。 */
const inMyContract = (actor: Actor): SQL => {
  const mine = and(eq(projects.customerId, actor.userId), isNull(projects.deletedAt));
  return or(
    exists(
      getDb()
        .select({ one: sql`1` })
        .from(contractFiles)
        .innerJoin(contracts, eq(contracts.id, contractFiles.contractId))
        .innerJoin(projects, eq(projects.id, contracts.projectId))
        .where(and(eq(contractFiles.fileId, files.id), mine)),
    ),
    exists(
      getDb()
        .select({ one: sql`1` })
        .from(invoices)
        .innerJoin(projects, eq(projects.id, invoices.projectId))
        .where(and(eq(invoices.fileId, files.id), eq(invoices.status, "issued"), mine)),
    ),
  )!;
};

/** 只能看到一部分的角色，每种用途各自的条件。没有列出的一律不可见。 */
function partlyVisible(actor: Actor, scene: UploadScene, scope: "own" | "assigned"): SQL | undefined {
  if (scope === "assigned") {
    return scene === "deliverablePreview" || scene === "deliverableFinal"
      ? inDeliverable(participates(actor))
      : undefined;
  }
  switch (scene) {
    case "inquiryAttachment":
      return or(eq(files.uploadedBy, actor.userId), inMyInquiry(actor));
    case "quotePdf":
      return inMyQuote(actor);
    case "deliverablePreview":
      return submittedToMe(actor);
    case "deliverableFinal":
      return releasedToMe(actor);
    case "contractVoucher":
      return inMyContract(actor);
    default:
      return undefined;
  }
}

/** 当前用户能看到的文件，直接带进数据库查询（handoff 12.3）。 */
export function visibleTo(actor: Actor): SQL {
  const conditions = (Object.keys(uploadScenes) as UploadScene[]).flatMap((scene) => {
    const scope = scopeOf(actor, sceneAbilities[scene].view);
    if (!scope) return [];
    if (scope === "all") return [eq(files.scene, scene)];
    const condition = partlyVisible(actor, scene, scope);
    return condition ? [and(eq(files.scene, scene), condition)] : [];
  });
  return and(isNull(files.deletedAt), or(...conditions) ?? sql`false`)!;
}

/** 校验通过后生成公开副本、在官网上展示的用途。其余文件只存在于私有桶。 */
export const isPublicScene = (scene: UploadScene) => scene === "workAsset" || scene === "workDrawing";

/** 能当缩略图的衍生图。私有图片只有一张；官网素材有多种尺寸，使用时取最小的。 */
export const isThumbnail = like(fileDerivatives.variant, "%.webp");

/** 衍生文件的路径由原文件决定，任务重做时覆盖原来的，不会留下没人认领的文件。 */
export const derivativeKey = (objectKey: string, variant: string) =>
  `${objectKey.replace(/\.[a-z0-9]+$/, "")}/${variant}`;

/** 带“审核稿”水印的副本，客户只能拿到它。名称不以 .webp 结尾，不会被当成普通缩略图。 */
export const reviewVariants = {
  /** 与原文件同样的尺寸和格式，供下载 */
  file: "review",
  /** 页面上看的大图和小图，只有图片有 */
  large: "review-large",
  small: "review-small",
} as const;

/** 客户可以看了：水印副本已经生成，或者是不加水印的视频。查询必须已连接 files。 */
export const reviewCopyReady = (): SQL<boolean> => sql<boolean>`(${files.extension} = 'mp4' or ${hasReviewCopy()})`;

const hasReviewCopy = (): SQL =>
  exists(
    getDb()
      .select({ one: sql`1` })
      .from(fileDerivatives)
      .where(and(eq(fileDerivatives.fileId, files.id), eq(fileDerivatives.variant, reviewVariants.file))),
  );

/** 客户看预览版只能看带水印的副本。视频没有水印，直接看原文件（handoff 10.6 只要求图片和 PDF）。 */
export const needsReviewCopy = (actor: Actor, file: { scene: UploadScene; extension: string }) =>
  actor.role === "customer" && file.scene === "deliverablePreview" && file.extension !== "mp4";
