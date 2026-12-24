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

export const exceedsPixelLimit = ({ width, height }: ImageInfo) =>
  width * height > uploadPolicy.imageMaxPixels;

const encoders = {
  webp: { contentType: "image/webp", encode: (image: Sharp) => image.webp({ quality: 82 }) },
  avif: { contentType: "image/avif", encode: (image: Sharp) => image.avif({ quality: 60 }) },
} as const;
type Encoding = keyof typeof encoders;

/** 按拍摄方向转正后缩小。输出不带任何元数据，拍摄位置随之去除（handoff 14.5）。 */
async function render(path: string, width: number, encoding: Encoding): Promise<Variant> {
  const { contentType, encode } = encoders[encoding];
  const resized = open(path).autoOrient().resize({ width, withoutEnlargement: true });
  const { data, info } = await encode(resized).toBuffer({ resolveWithObject: true });
  return {
    name: `${info.width}.${encoding}`,
    contentType,
    width: info.width,
    height: info.height,
    body: data,
  };
}

/** 官网图片的全部尺寸。原图不够宽时，最大一张就用原图宽度，不放大。逐张生成，内存里只留一张。 */
export async function* websiteVariants(path: string, original: ImageInfo): AsyncGenerator<Variant> {
  const widths = new Set(uploadPolicy.imageWidths.map((width) => Math.min(width, original.width)));
  for (const width of widths) {
    yield await render(path, width, "webp");
    yield await render(path, width, "avif");
  }
}

export const thumbnail = (path: string) => render(path, uploadPolicy.thumbnailWidth, "webp");

/** 直接写进页面的低清占位图，约一两百字节。 */
export async function placeholderOf(path: string): Promise<string> {
  const data = await open(path).autoOrient().resize({ width: 16 }).webp({ quality: 40 }).toBuffer();
  return `data:image/webp;base64,${data.toString("base64")}`;
}
