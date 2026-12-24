import { and, asc, eq, isNull, not, or, sql, type SQL } from "drizzle-orm";
import { businessDefaults } from "@/config/business";
import { getEnv } from "@/config/env";
import { messages } from "@/config/messages";
import { deliverables, downloadLogs, fileDerivatives, files } from "@/db/schema";
import type { Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import {
  contentDisposition,
  deleteObject,
  headObject,
  publicUrl,
  readObject,
  signPrivateLink,
} from "@/server/storage";
import {
  inDeliverable,
  isThumbnail,
  needsReviewCopy,
  reviewVariants,
  submittedToMe,
  visibleTo,
} from "./access";
import { isApprovedVersion, isReleased, isSettled } from "./release";
import { contentTypeOf, isPreviewable } from "./signature";

const notFound = () => new AppError("not_found", messages.targetNotFound);

/**
 * 核对对象与校验通过时是同一份内容。上传凭证在 30 分钟内仍然有效，
 * 上传人可能在校验通过后用它换成别的内容，因此每次交付前都比对一次。
 */
async function assertUnchanged(file: { id: string; objectKey: string; checksum: string | null }) {
  const current = await headObject("private", file.objectKey);
  if (current && current.checksum === file.checksum) return;
  getLogger().error(
    { fileId: file.id, alert: "file_tampered" },
    current ? "文件内容在校验后被替换，已停止下载" : "文件记录还在，但存储中的对象不见了",
  );
  if (current) {
    await getDb()
      .update(files)
      .set({ status: "rejected", rejectReason: "文件内容在校验后被替换，请重新上传。" })
      .where(eq(files.id, file.id));
    await deleteObject("private", file.objectKey);
  }
  throw notFound();
}

export type DownloadMode = "attachment" | "inline";

/** 客户点了自己项目的正式版：说明为什么现在不能下载（R7-T10）。别人的文件不会走到这里。 */
async function explainLockedFinal(actor: Actor, fileId: string): Promise<AppError | null> {
  if (actor.role !== "customer") return null;
  const check = (condition: SQL) => sql<boolean>`${inDeliverable(condition)}`;
  const [file] = await getDb()
    .select({
      isApproved: check(eq(deliverables.status, "approved")),
      isCurrent: check(isApprovedVersion()),
      isPaid: check(sql`(${isSettled()} or ${isReleased()})`),
    })
    .from(files)
    .where(
      and(
        eq(files.id, fileId),
        eq(files.scene, "deliverableFinal"),
        eq(files.status, "available"),
        isNull(files.deletedAt),
        submittedToMe(actor),
      ),
    );
  if (!file) return null;
  const { isApproved, isCurrent, isPaid } = file;
  return new AppError(
    "conflict",
    !isApproved
      ? "正式版要在您确认成果、并且款项结清后才能下载。"
      : !isCurrent
        ? "这一版已经被新的版本替代，请下载最后确认的那一版。"
        : !isPaid
          ? "正式版要在款项结清后才能下载。需要提前使用，请与我们联系。"
          : `项目完结已超过 ${businessDefaults.downloadRetentionMonths} 个月，下载已经关闭。仍然需要，请与我们联系重新开放。`,
  );
}

const reviewCopyPending = () =>
  new AppError("conflict", "审核稿正在生成，通常几分钟内完成，请稍后再打开。");

/**
 * 签发一次下载或预览。归属和状态写在查询条件里，查不到就是“不存在”，不会产生链接；
 * 先写下载记录再给出链接（handoff 14.4）。
 */
export async function createDownload(
  actor: Actor,
  fileId: string,
  { mode, ip }: { mode: DownloadMode; ip: string },
): Promise<string> {
  const [file] = await getDb()
    .select({
      id: files.id,
      objectKey: files.objectKey,
      name: files.originalName,
      extension: files.extension,
      checksum: files.checksum,
      scene: files.scene,
    })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.status, "available"), visibleTo(actor)));
  if (!file || (mode === "inline" && !isPreviewable(file.extension))) {
    getLogger().warn(
      { alert: "access_denied", fileId, userId: actor.userId, role: actor.role },
      "下载被拒绝：文件不存在、不可用或无权查看",
    );
    throw (await explainLockedFinal(actor, fileId)) ?? notFound();
  }
  await assertUnchanged(file);
  let { objectKey, name } = file;
  if (needsReviewCopy(actor, file)) {
    const copy = await reviewCopyOf(fileId);
    if (!copy) throw reviewCopyPending();
    objectKey = copy.objectKey;
    name = `审核稿-${file.name}`;
  }
  await getDb()
    .insert(downloadLogs)
    .values({ fileId: file.id, fileName: name, userId: actor.userId, ip });
  return signPrivateLink({
    key: objectKey,
    contentType: contentTypeOf(file.extension),
    disposition: contentDisposition(mode, name),
  });
}

async function reviewCopyOf(fileId: string): Promise<{ objectKey: string } | undefined> {
  const [copy] = await getDb()
    .select({ objectKey: fileDerivatives.objectKey })
    .from(fileDerivatives)
    .where(and(eq(fileDerivatives.fileId, fileId), eq(fileDerivatives.variant, reviewVariants.file)));
  return copy;
}

export type Thumbnail = { redirect: string } | { body: Buffer };

/**
 * 私有图片的缩略图。成果预览版给客户看的一律是带水印的副本；员工没有水印也能看，便于检查原稿。
 * large 为成果审核页上看的大图。
 *
 * 生产环境跳转到短时链接；其他环境由网站中转，
 * 因为备案完成前没有自定义域名，存储桶的默认域名只能下载、不能显示（handoff 14.1）。
 */
export async function createThumbnail(
  actor: Actor,
  fileId: string,
  size: "small" | "large" = "small",
): Promise<Thumbnail> {
  const reviewCopy = eq(fileDerivatives.variant, reviewVariants[size]);
  const isPreview = eq(files.scene, "deliverablePreview");
  // 大图只有审核稿才有；小图里，客户看成果时只能取带水印的那张
  const wanted =
    size === "large"
      ? and(isPreview, reviewCopy)
      : actor.role === "customer"
        ? or(and(isPreview, reviewCopy), and(not(isPreview), isThumbnail))
        : isThumbnail;
  const [image] = await getDb()
    .select({ bucket: fileDerivatives.bucket, objectKey: fileDerivatives.objectKey })
    .from(fileDerivatives)
    .innerJoin(files, eq(files.id, fileDerivatives.fileId))
    .where(
      and(
        eq(files.id, fileId),
        eq(files.status, "available"),
        wanted,
        visibleTo(actor),
      ),
    )
    .orderBy(asc(fileDerivatives.width))
    .limit(1);
  if (!image) throw notFound();
  if (getEnv().APP_ENV !== "production") {
    return { body: await readObject(image.bucket, image.objectKey) };
  }
  if (image.bucket === "public") return { redirect: publicUrl(image.objectKey) };
  return { redirect: await signPrivateLink({ key: image.objectKey, contentType: "image/webp" }) };
}
