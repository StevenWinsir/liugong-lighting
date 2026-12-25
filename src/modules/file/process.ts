import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { cacheTags } from "@/config/cache";
import { uploadPolicy } from "@/config/upload";
import { fileDerivatives, files, type FileBucket } from "@/db/schema";
import { getDb } from "@/server/db";
import { enqueue } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import {
  deleteObject,
  downloadObject,
  headObject,
  publishObject,
  putObject,
  readHead,
  readObject,
} from "@/server/storage";
import { derivativeKey, isPublicScene } from "./access";
import {
  drawingVariants,
  inspectImage,
  pixelLimitOf,
  placeholderOf,
  thumbnail,
  websiteVariants,
  type Variant,
} from "./images";
import {
  contentTypeOf,
  isProcessableImage,
  matchesFormat,
  SIGNATURE_BYTES,
} from "./signature";

type FileRow = typeof files.$inferSelect;
type Derivative = Omit<typeof fileDerivatives.$inferInsert, "fileId">;
type Outcome =
  | { rejected: string }
  | {
      checksum: string;
      derivatives: Derivative[];
      image?: { width: number; height: number; placeholder: string };
    };

async function store(file: FileRow, bucket: FileBucket, variant: Variant): Promise<Derivative> {
  const objectKey = derivativeKey(file.objectKey, variant.name);
  await putObject(bucket, objectKey, variant.body, variant.contentType);
  const { name, width, height, body } = variant;
  return { variant: name, bucket, objectKey, width, height, size: body.length };
}

async function processImage(file: FileRow, checksum: string): Promise<Outcome> {
  const path = join(tmpdir(), `liugong-${randomUUID()}.${file.extension}`);
  try {
    await downloadObject("private", file.objectKey, path);
    const info = await inspectImage(path);
    if (!info) return { rejected: "图片已损坏，无法打开，请重新导出后上传。" };
    const isWebsiteImage = isPublicScene(file.scene);
    const maxPixels = pixelLimitOf(file.extension);
    if (info.width * info.height > maxPixels) {
      const limit = maxPixels / 10_000;
      // 审核稿太大同样不接收：加不了水印，客户就看不到
      if (isWebsiteImage || file.scene === "deliverablePreview") {
        const advice = file.extension === "webp" ? "请缩小，或导出为 JPG、PNG 后上传。" : "请缩小后上传。";
        return { rejected: `图片超过 ${limit} 万像素，${advice}` };
      }
      // 客户的大幅扫描图照常接收，只是没有缩略图
      return { checksum, derivatives: [] };
    }
    const derivatives: Derivative[] = [];
    try {
      if (isWebsiteImage) {
        const variants = file.scene === "workDrawing" ? drawingVariants : websiteVariants;
        for await (const variant of variants(path, info)) {
          derivatives.push(await store(file, "public", variant));
        }
      } else {
        derivatives.push(await store(file, "private", await thumbnail(path)));
      }
      return { checksum, derivatives, image: { ...info, placeholder: await placeholderOf(path) } };
    } catch (error) {
      // 存储服务的错误要重试；解码错误再试也一样，说明文件只有开头是好的
      if (error instanceof Error && error.name === "StorageError") throw error;
      getLogger().warn({ err: error, fileId: file.id }, "图片解码失败");
      return { rejected: "图片内容不完整，无法打开，请重新导出后上传。" };
    }
  } finally {
    await rm(path, { force: true });
  }
}

/** 要加审核稿水印的 PDF，先确认加得上。 */
async function inspectReviewPdf(file: FileRow): Promise<string | null> {
  if (file.size > uploadPolicy.reviewPdfMaxBytes) {
    const limit = uploadPolicy.reviewPdfMaxBytes / 1024 ** 2;
    return `预览版 PDF 不能超过 ${limit} MB，请压缩后上传，或拆成几份。`;
  }
  // 处理 PDF 的库只在用到时加载，不增加网站进程的内存
  const { pdfProblem } = await import("./watermark");
  return pdfProblem(await readObject("private", file.objectKey));
}

/** 核对文件：存在、大小一致、内容与扩展名相符。图片再生成其他尺寸。 */
async function inspect(file: FileRow): Promise<Outcome> {
  const object = await headObject("private", file.objectKey);
  if (!object) return { rejected: "没有收到文件内容，请重新上传。" };
  if (object.size !== file.size) return { rejected: "收到的文件大小与原文件不一致，请重新上传。" };
  const head = await readHead("private", file.objectKey, Math.min(SIGNATURE_BYTES, file.size));
  if (!matchesFormat(file.extension, head)) {
    return { rejected: `文件内容不是 ${file.extension} 格式，请确认没有改过扩展名。` };
  }
  if (isProcessableImage(file.extension)) return processImage(file, object.checksum);
  if (file.scene === "deliverablePreview" && file.extension === "pdf") {
    const problem = await inspectReviewPdf(file);
    if (problem) return { rejected: problem };
  }
  if (!isPublicScene(file.scene)) return { checksum: object.checksum, derivatives: [] };

  // 官网上展示的视频和 PDF 需要公开访问，核对通过后才复制到公开桶
  const variant = "original";
  const objectKey = `${derivativeKey(file.objectKey, variant)}.${file.extension}`;
  await publishObject(file.objectKey, objectKey, contentTypeOf(file.extension));
  return {
    checksum: object.checksum,
    derivatives: [{ variant, bucket: "public", objectKey, size: object.size }],
  };
}

/**
 * 处理一个刚上传完的文件。可以重复执行：已经有结论的直接返回；
 * 中途被打断的从头再做，衍生图覆盖同一路径，结果只在最后一次性写入。
 */
export async function processFile(
  fileId: string,
  /** 服务器本机导入时关闭：录入完成后统一刷新一次，不必每张图排一个任务 */
  { refreshCache = true } = {},
): Promise<void> {
  const db = getDb();
  const [file] = await db.select().from(files).where(eq(files.id, fileId));
  if (file?.status === "rejected") return deleteObject("private", file.objectKey);
  if (file?.status !== "verifying") return;

  const outcome = await inspect(file);
  const stillVerifying = and(eq(files.id, fileId), eq(files.status, "verifying"));
  if ("rejected" in outcome) {
    // 先记下结论再删除对象。删除失败时任务会重试，由开头的判断补删
    await db
      .update(files)
      .set({ status: "rejected", rejectReason: outcome.rejected })
      .where(stillVerifying);
    getLogger().warn({ fileId, scene: file.scene, reason: outcome.rejected }, "文件未通过校验");
    return deleteObject("private", file.objectKey);
  }

  const { checksum, derivatives, image } = outcome;
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(files)
      .set({ status: "available", checksum, ...image })
      .where(stillVerifying)
      .returning({ id: files.id });
    if (updated.length === 0) return;
    if (derivatives.length > 0) {
      await tx.insert(fileDerivatives).values(derivatives.map((item) => ({ ...item, fileId })));
    }
    if (refreshCache && isPublicScene(file.scene)) {
      await enqueue(tx, "cacheRefresh", { tags: [cacheTags.works] });
    }
  });
}
