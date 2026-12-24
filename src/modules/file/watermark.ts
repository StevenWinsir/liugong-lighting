import { readFileSync } from "node:fs";
import {
  degrees,
  EncryptedPDFError,
  PDFDocument,
  rgb,
  type PDFPage,
} from "@cantoo/pdf-lib";
import { create, type Font } from "fontkit";
import sharp from "sharp";
import { uploadPolicy } from "@/config/upload";
import { documentFonts } from "@/server/assets";
import type { ImageInfo } from "./images";

/**
 * 审核稿水印（handoff 14.4、R7-09）：斜着铺满整个画面，裁掉一角仍看得到。
 * 文字先转成图形再画，不依赖服务器或看图软件里的字体。只处理副本，原文件不动。
 */

/** 向右上倾斜的角度 */
const ANGLE = 30;
const OPACITY = 0.4;
/** 横竖间隔，以字号为单位 */
const GAP = 3;
/** 深色字配浅色边：夜景图和白底图纸上都看得清 */
const INK = { red: 15, green: 23, blue: 42 };

type Outline = {
  /** 以左上角为原点、y 向下的路径，字号为 1 */
  path: string;
  width: number;
  height: number;
};

let loaded: Font | undefined;

function loadFont(): Font {
  if (loaded) return loaded;
  const opened = create(readFileSync(documentFonts.bold));
  if (!("layout" in opened)) throw new Error("水印字体不是单个字体文件");
  loaded = opened;
  return opened;
}

function outline(text: string): Outline {
  const font = loadFont();
  const { glyphs, positions } = font.layout(text);
  const em = font.unitsPerEm;
  const { ascent } = font;
  let x = 0;
  const parts = glyphs.map((glyph, index) => {
    // 字体里没有的字会画成空框，水印看不出是哪个项目，不如直接失败
    if (glyph.id === 0) throw new Error("水印文字里有字体不支持的字");
    const path = glyph.path.scale(1 / em, -1 / em).translate(x / em, ascent / em).toSVG();
    x += positions[index]!.xAdvance;
    return path;
  });
  return { path: parts.join(""), width: x / em, height: (ascent - font.descent) / em };
}

/** 倾斜之后占的宽高，加上间隔，就是一格的大小。 */
function cellOf({ width, height }: Outline) {
  const radians = (ANGLE * Math.PI) / 180;
  const [sin, cos] = [Math.sin(radians), Math.cos(radians)];
  return { width: width * cos + height * sin + GAP, height: width * sin + height * cos + GAP };
}

/** 横向约两个、纵向至少一个完整的水印，窄长的画面也能放下一整个。 */
function fontSizeFor(canvas: { width: number; height: number }, cell: { width: number; height: number }): number {
  return Math.min(canvas.width / cell.width / 2, canvas.height / cell.height / 1.5);
}

/** 一格水印的图片，由 sharp 平铺到整张图上。 */
function tile(text: Outline, canvas: ImageInfo): Buffer {
  const cell = cellOf(text);
  const size = fontSizeFor(canvas, cell);
  const [width, height] = [cell.width * size, cell.height * size].map((value) => Math.max(1, Math.floor(value)));
  const { red, green, blue } = INK;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <g opacity="${OPACITY}" transform="translate(${width! / 2} ${height! / 2}) rotate(${-ANGLE}) scale(${size}) translate(${-text.width / 2} ${-text.height / 2})">
        <path d="${text.path}" fill="rgb(${red},${green},${blue})" stroke="white" stroke-width="0.12" stroke-linejoin="round" paint-order="stroke"/>
      </g>
    </svg>`,
  );
}

const imageFormats = {
  jpg: {
    contentType: "image/jpeg",
    // 不做编码优化：它要缓存整张图，8000 万像素时内存从 0.4 GB 涨到 1.3 GB，只省一成体积
    options: { quality: 92, chromaSubsampling: "4:4:4", optimiseCoding: false },
    format: "jpeg",
  },
  png: { contentType: "image/png", options: {}, format: "png" },
  webp: { contentType: "image/webp", options: { quality: 92 }, format: "webp" },
} as const;

export const isMarkableImage = (extension: string): extension is keyof typeof imageFormats =>
  Object.hasOwn(imageFormats, extension);

export type MarkedImage = ImageInfo & { body: Buffer; contentType: string };

/** 给图片加水印，尺寸和格式与原图相同，按拍摄方向转正，不带拍摄位置等元数据。 */
export async function markImage(
  path: string,
  extension: keyof typeof imageFormats,
  size: ImageInfo,
  text: string,
): Promise<MarkedImage> {
  const { format, options, contentType } = imageFormats[extension];
  const { data, info } = await sharp(path, { limitInputPixels: uploadPolicy.imageMaxPixels, failOn: "error" })
    .autoOrient()
    .composite([{ input: tile(outline(text), size), tile: true }])
    .toFormat(format, options)
    .toBuffer({ resolveWithObject: true });
  return { body: data, contentType, width: info.width, height: info.height };
}

/** 由已经加好水印的图片缩小，供页面显示。 */
export async function shrinkMarked(marked: Buffer, width: number): Promise<MarkedImage> {
  const { data, info } = await sharp(marked, { limitInputPixels: uploadPolicy.imageMaxPixels })
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer({ resolveWithObject: true });
  return { body: data, contentType: "image/webp", width: info.width, height: info.height };
}

/** 水印只画一次，嵌入后每一页、每一格都引用它，文件不会明显变大。 */
async function embedMark(document: PDFDocument, text: Outline) {
  const source = await PDFDocument.create();
  const scale = 100;
  const page = source.addPage([text.width * scale, text.height * scale]);
  const { red, green, blue } = INK;
  const at = { x: 0, y: text.height * scale, scale };
  page.drawSvgPath(text.path, { ...at, borderColor: rgb(1, 1, 1), borderWidth: 0.05 });
  page.drawSvgPath(text.path, { ...at, color: rgb(red / 255, green / 255, blue / 255) });
  return document.embedPage(page);
}

/** 按看到的方向铺水印：页面可能带旋转，也可能只显示其中一部分（裁剪框）。 */
function markPage(page: PDFPage, mark: Awaited<ReturnType<typeof embedMark>>, text: Outline): void {
  const box = page.getCropBox();
  const turn = ((page.getRotation().angle % 360) + 360) % 360;
  const sideways = turn % 180 !== 0;
  const cell = cellOf(text);
  const size = fontSizeFor(
    sideways ? { width: box.height, height: box.width } : { width: box.width, height: box.height },
    cell,
  );
  const [stepX, stepY] = (sideways ? [cell.height, cell.width] : [cell.width, cell.height]).map((side) => side * size) as [number, number];
  const angle = ((ANGLE + turn) * Math.PI) / 180;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const [halfWidth, halfHeight] = [(text.width * size) / 2, (text.height * size) / 2];
  const columns = Math.ceil(box.width / stepX);
  const rows = Math.ceil(box.height / stepY);
  for (let column = 0; column < columns; column += 1) {
    for (let row = 0; row < rows; row += 1) {
      const x = box.x + (column + 0.5) * stepX;
      const y = box.y + (row + 0.5) * stepY;
      page.drawPage(mark, {
        x: x - halfWidth * cos + halfHeight * sin,
        y: y - halfWidth * sin - halfHeight * cos,
        width: text.width * size,
        height: text.height * size,
        rotate: degrees(ANGLE + turn),
        opacity: OPACITY,
      });
    }
  }
}

async function openAndMark(body: Uint8Array, text: string): Promise<PDFDocument> {
  const document = await PDFDocument.load(body, { updateMetadata: false });
  const shape = outline(text);
  const mark = await embedMark(document, shape);
  const pages = document.getPages();
  if (pages.length === 0) throw new Error("PDF 没有页面");
  for (const page of pages) markPage(page, mark, shape);
  return document;
}

/** 给 PDF 的每一页加水印，文字和线条仍是矢量，放大不糊。 */
export async function markPdf(body: Uint8Array, text: string): Promise<Buffer> {
  return Buffer.from(await (await openAndMark(body, text)).save());
}

/** 结束标记之后可能还有少量多余内容，在末尾这么多字节里找 */
const END_BYTES = 2048;

/** 上传时先试加一次。加不上的当场说明原因，不等提交给客户之后才失败。 */
export async function pdfProblem(body: Uint8Array): Promise<string | null> {
  const damaged = "PDF 内容不完整或已损坏，无法打开，请重新导出后上传。";
  // 解析库会尽量修复残缺的文件，只传了一半的也能打开，但会缺页。完整的文件末尾一定有结束标记
  if (!Buffer.from(body.subarray(-END_BYTES)).includes("%%EOF")) return damaged;
  try {
    await openAndMark(body, "审核稿");
    return null;
  } catch (error) {
    return error instanceof EncryptedPDFError
      ? "PDF 设了密码或限制编辑，无法加审核稿水印。请去掉限制，重新导出后上传。"
      : damaged;
  }
}
