import sharp, { type Sharp } from "sharp";
import { uploadPolicy } from "@/config/upload";

// 图片处理与网站同在一台服务器：不缓存、每张图只用一个线程，避免挤占网站
sharp.cache(false);
sharp.concurrency(1);

export type ImageInfo = {
  /** 按拍摄方向转正之后的宽高 */
  width: number;
  height: number;
};

export type Variant = {
  /** 规格，例如 960.webp */
  name: string;
  contentType: string;
  width: number;
  height: number;
  body: Buffer;
};

const open = (path: string) =>
  sharp(path, { limitInputPixels: uploadPolicy.imageMaxPixels, failOn: "error" });

/** 读取图片信息。不是图片或已损坏时返回 null。 */
export async function inspectImage(path: string): Promise<ImageInfo | null> {
  try {
    // 先不限制像素数，超限时要能给出准确的原因
    const { autoOrient } = await sharp(path, { limitInputPixels: false }).metadata();
    return autoOrient.width && autoOrient.height ? autoOrient : null;
  } catch {
    return null;
  }
}

/** 这种格式的图片最多多少像素，超过的不解码。 */
export const pixelLimitOf = (extension: string): number =>
  extension === "webp" ? uploadPolicy.webpMaxPixels : uploadPolicy.imageMaxPixels;

const encoders = {
  webp: { format: "webp", encode: (image: Sharp) => image.webp({ quality: 82 }) },
  avif: { format: "avif", encode: (image: Sharp) => image.avif({ quality: 60 }) },
  /** 图纸：线条和文字不能糊。导出的图纸用无损，扫描件本来就是有损的，用高质量即可 */
  lossless: { format: "webp", encode: (image: Sharp) => image.webp({ lossless: true }) },
  fine: { format: "webp", encode: (image: Sharp) => image.webp({ quality: 92 }) },
} as const;
type Encoding = keyof typeof encoders;

/** 按拍摄方向转正后缩小。输出不带任何元数据，拍摄位置随之去除（handoff 14.5）。 */
async function render(path: string, width: number, encoding: Encoding): Promise<Variant> {
  const { format, encode } = encoders[encoding];
  const resized = open(path).autoOrient().resize({ width, withoutEnlargement: true });
  const { data, info } = await encode(resized).toBuffer({ resolveWithObject: true });
  return {
    name: `${info.width}.${format}`,
    contentType: `image/${format}`,
    width: info.width,
    height: info.height,
    body: data,
  };
}

/** 原图不够宽时，最大一张就用原图宽度，不放大。 */
const fitWidths = (widths: readonly number[], original: ImageInfo) =>
  new Set(widths.map((width) => Math.min(width, original.width)));

/** 官网图片的全部尺寸。逐张生成，内存里只留一张。 */
export async function* websiteVariants(path: string, original: ImageInfo): AsyncGenerator<Variant> {
  for (const width of fitWidths(uploadPolicy.imageWidths, original)) {
    yield await render(path, width, "webp");
    yield await render(path, width, "avif");
  }
}

/** 图纸的全部尺寸，最大一张供放大查看。只有 WebP：AVIF 的有损压缩会让细线发虚。 */
export async function* drawingVariants(path: string, original: ImageInfo): AsyncGenerator<Variant> {
  const encoding = path.endsWith(".jpg") ? "fine" : "lossless";
  for (const width of fitWidths(uploadPolicy.drawingWidths, original)) {
    yield await render(path, width, encoding);
  }
}

export const thumbnail = (path: string) => render(path, uploadPolicy.thumbnailWidth, "webp");

/** 直接写进页面的低清占位图，约一两百字节。 */
export async function placeholderOf(path: string): Promise<string> {
  const data = await open(path).autoOrient().resize({ width: 16 }).webp({ quality: 40 }).toBuffer();
  return `data:image/webp;base64,${data.toString("base64")}`;
}
