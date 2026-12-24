import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { uploadPolicy } from "@/config/upload";
import { fileDerivatives, files } from "@/db/schema";
import { getDb } from "@/server/db";
import { downloadObject, headObject, putObject, readObject } from "@/server/storage";
import { derivativeKey, reviewVariants } from "./access";
import { inspectImage } from "./images";

type Copy = { variant: string; body: Buffer; contentType: string; width?: number; height?: number };
type Source = { objectKey: string; extension: string };

async function copiesOfImage({ objectKey, extension }: Source, text: string): Promise<Copy[]> {
  const { isMarkableImage, markImage, shrinkMarked } = await import("./watermark");
  if (!isMarkableImage(extension)) throw new Error(`不支持给 ${extension} 加审核稿水印`);
  const path = join(tmpdir(), `liugong-${randomUUID()}.${extension}`);
  try {
    await downloadObject("private", objectKey, path);
    const size = await inspectImage(path);
    if (!size) throw new Error("图片打不开，无法加审核稿水印");
    const marked = await markImage(path, extension, size, text);
    return [
      { variant: reviewVariants.file, ...marked },
      { variant: reviewVariants.large, ...(await shrinkMarked(marked.body, uploadPolicy.reviewImageWidth)) },
      { variant: reviewVariants.small, ...(await shrinkMarked(marked.body, uploadPolicy.thumbnailWidth)) },
    ];
  } finally {
    await rm(path, { force: true });
  }
}

/**
 * 生成一个文件带水印的副本，客户只能拿到它（R7-09）。原文件不动。
 * 可以重复执行：副本覆盖同一路径，全部存好后才一次性登记，中途失败时客户仍然看不到。
 */
export async function createReviewCopy(fileId: string, text: string): Promise<void> {
  const db = getDb();
  const [file] = await db.select().from(files).where(eq(files.id, fileId));
  if (file?.status !== "available") throw new Error("文件不可用，无法加审核稿水印");
  const current = await headObject("private", file.objectKey);
  if (current?.checksum !== file.checksum) throw new Error("文件内容与校验时不一致，没有生成审核稿");

  let copies: Copy[];
  if (file.extension === "pdf") {
    const { markPdf } = await import("./watermark");
    const body = await markPdf(await readObject("private", file.objectKey), text);
    copies = [{ variant: reviewVariants.file, body, contentType: "application/pdf" }];
  } else {
    copies = await copiesOfImage(file, text);
  }
  const rows = [];
  for (const { variant, body, contentType, width, height } of copies) {
    const objectKey = derivativeKey(file.objectKey, variant);
    await putObject("private", objectKey, body, contentType);
    rows.push({ fileId, variant, bucket: "private" as const, objectKey, width, height, size: body.length });
  }
  await db.insert(fileDerivatives).values(rows).onConflictDoNothing();
}
