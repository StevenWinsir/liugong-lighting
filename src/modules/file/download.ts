import { and, asc, eq } from "drizzle-orm";
import { getEnv } from "@/config/env";
import { messages } from "@/config/messages";
import { downloadLogs, fileDerivatives, files } from "@/db/schema";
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
import { isThumbnail, visibleTo } from "./access";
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
    })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.status, "available"), visibleTo(actor)));
  if (!file || (mode === "inline" && !isPreviewable(file.extension))) {
    getLogger().warn(
      { alert: "access_denied", fileId, userId: actor.userId, role: actor.role },
      "下载被拒绝：文件不存在、不可用或无权查看",
    );
    throw notFound();
  }
  await assertUnchanged(file);
  await getDb()
    .insert(downloadLogs)
    .values({ fileId: file.id, fileName: file.name, userId: actor.userId, ip });
  return signPrivateLink({
    key: file.objectKey,
    contentType: contentTypeOf(file.extension),
    disposition: contentDisposition(mode, file.name),
  });
}

export type Thumbnail = { redirect: string } | { body: Buffer };

/**
 * 私有图片的缩略图。生产环境跳转到短时链接；其他环境由网站中转，
 * 因为备案完成前没有自定义域名，存储桶的默认域名只能下载、不能显示（handoff 14.1）。
 */
export async function createThumbnail(actor: Actor, fileId: string): Promise<Thumbnail> {
  const [image] = await getDb()
    .select({ bucket: fileDerivatives.bucket, objectKey: fileDerivatives.objectKey })
    .from(fileDerivatives)
    .innerJoin(files, eq(files.id, fileDerivatives.fileId))
    .where(
      and(
        eq(files.id, fileId),
        eq(files.status, "available"),
        isThumbnail,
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
