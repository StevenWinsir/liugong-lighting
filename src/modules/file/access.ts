import { and, eq, isNull, like, or, sql, type SQL } from "drizzle-orm";
import type { Ability } from "@/config/permissions";
import { uploadScenes, type UploadScene } from "@/config/upload";
import { fileDerivatives, files } from "@/db/schema";
import { can, deny, scopeOf, type Actor } from "@/modules/identity";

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
};

/**
 * 能不能为某种用途上传。文件先归在上传人自己的表单里，所以按 own 判断；
 * 设计师只能上传到自己参与的项目，项目表在 R7 建立，在此之前一律拒绝。
 */
export function authorizeUpload(actor: Actor, scene: UploadScene): void {
  if (!canUpload(actor, scene)) deny(actor, sceneAbilities[scene].upload[0]!);
}

const canUpload = (actor: Actor, scene: UploadScene) =>
  sceneAbilities[scene].upload.some((ability) => can(actor, ability, { own: true }));

/** 当前用户可以上传的用途，页面据此显示上传入口。 */
export const uploadableScenes = (actor: Actor): UploadScene[] =>
  (Object.keys(uploadScenes) as UploadScene[]).filter((scene) => canUpload(actor, scene));

/**
 * 当前用户能看到的文件，直接带进数据库查询（handoff 12.3）。
 * 客户只能看到自己上传的询单附件。成果、合同的归属和放行条件取决于项目，由 R7、R8 在这里补充，
 * 没有补充之前不可见。
 */
export function visibleTo(actor: Actor): SQL {
  const conditions = (Object.keys(uploadScenes) as UploadScene[]).flatMap((scene) => {
    const scope = scopeOf(actor, sceneAbilities[scene].view);
    if (scope === "all") return [eq(files.scene, scene)];
    if (scope === "own" && scene === "inquiryAttachment") {
      return [and(eq(files.scene, scene), eq(files.uploadedBy, actor.userId))];
    }
    return [];
  });
  return and(isNull(files.deletedAt), or(...conditions) ?? sql`false`)!;
}

/** 校验通过后生成公开副本、在官网上展示的用途。其余文件只存在于私有桶。 */
export const isPublicScene = (scene: UploadScene) => scene === "workAsset" || scene === "workDrawing";

/** 能当缩略图的衍生图。私有图片只有一张；官网素材有多种尺寸，使用时取最小的。 */
export const isThumbnail = like(fileDerivatives.variant, "%.webp");
