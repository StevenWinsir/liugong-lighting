import { and, asc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { fileDerivatives, files } from "@/db/schema";
import { getDb } from "@/server/db";
import { publicUrl } from "@/server/storage";

type Source = { src: string; width: number };

/** 官网上的一张图：各种宽度由浏览器按屏幕挑选，直接从 CDN 读取。 */
export type PublicImage = {
  width: number;
  height: number;
  placeholder: string | null;
  /** 由小到大。图纸没有 avif */
  avif: Source[];
  webp: Source[];
};

/** 能公开展示的图片文件：校验通过、没有删除、已生成宽高。素材查询时一并带上这个条件。 */
export const publicImageFile = (): SQL =>
  and(eq(files.status, "available"), isNull(files.deletedAt), inArray(files.scene, ["workAsset", "workDrawing"]))!;

/** 按文件编号取图片地址。没有公开副本的不在结果里。 */
export async function getPublicImages(fileIds: readonly string[]): Promise<Map<string, PublicImage>> {
  const images = new Map<string, PublicImage>();
  if (fileIds.length === 0) return images;
  const rows = await getDb()
    .select({
      fileId: files.id,
      width: files.width,
      height: files.height,
      placeholder: files.placeholder,
      variant: fileDerivatives.variant,
      objectKey: fileDerivatives.objectKey,
      variantWidth: fileDerivatives.width,
    })
    .from(files)
    .innerJoin(fileDerivatives, eq(fileDerivatives.fileId, files.id))
    .where(
      and(inArray(files.id, [...new Set(fileIds)]), publicImageFile(), eq(fileDerivatives.bucket, "public")),
    )
    .orderBy(asc(fileDerivatives.width));
  for (const row of rows) {
    if (!row.width || !row.height || !row.variantWidth) continue;
    let image = images.get(row.fileId);
    if (!image) {
      const { width, height, placeholder } = row;
      image = { width, height, placeholder, avif: [], webp: [] };
      images.set(row.fileId, image);
    }
    const format = row.variant.endsWith(".avif") ? "avif" : "webp";
    image[format].push({ src: publicUrl(row.objectKey), width: row.variantWidth });
  }
  return images;
}
