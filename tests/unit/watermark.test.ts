import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { degrees, PDFDocument, PDFName, PDFRawStream, rgb } from "@cantoo/pdf-lib";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { markImage, markPdf, pdfProblem, shrinkMarked } from "@/modules/file/watermark";
import { photo } from "../support/samples";

const TEXT = "审核稿 XM20261224001 2026-12-24";
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "liugong-watermark-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

const save = async (name: string, body: Buffer) => {
  const path = join(folder, name);
  await writeFile(path, body);
  return path;
};
const plain = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

/** 把画面分成 3×3 格，每一格里与原图明显不同的像素占多少 */
async function changedParts(before: Buffer, after: Buffer): Promise<number[]> {
  const raw = (image: Buffer) => sharp(image).autoOrient().removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [a, b] = await Promise.all([raw(before), raw(after)]);
  expect([b.info.width, b.info.height]).toEqual([a.info.width, a.info.height]);
  const { width, height, channels } = a.info;
  const parts = Array.from({ length: 9 }, () => 0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * channels;
      if (Math.abs(a.data[at]! - b.data[at]!) > 25) parts[Math.floor((y * 3) / height) * 3 + Math.floor((x * 3) / width)]! += 1;
    }
  }
  return parts.map((count) => count / ((width * height) / 9));
}

describe("图片水印（R7-09）", () => {
  it.each([
    ["jpg", "夜景", "#0a1024", 2400, 1350],
    ["png", "白底图纸", "#ffffff", 1600, 2260],
    ["webp", "窄长立面", "#8899aa", 3000, 400],
  ] as const)("%s（%s）尺寸和格式不变，画面每一处都有水印", async (extension, _label, color, width, height) => {
    const format = extension === "jpg" ? "jpeg" : extension;
    const original = await plain(width, height, color).toFormat(format).toBuffer();
    const marked = await markImage(await save(`a.${extension}`, original), extension, { width, height }, TEXT);
    expect(await sharp(marked.body).metadata()).toMatchObject({ format, width, height });
    for (const share of await changedParts(original, marked.body)) {
      expect(share).toBeGreaterThan(0.005);
      // 不能盖住画面
      expect(share).toBeLessThan(0.3);
    }
  });

  it("手机竖拍的照片转正，去掉拍摄位置", async () => {
    const marked = await markImage(await save("photo.jpg", await photo()), "jpg", { width: 800, height: 1200 }, TEXT);
    const info = await sharp(marked.body).metadata();
    expect([info.width, info.height, info.orientation, info.exif]).toEqual([800, 1200, undefined, undefined]);
  });

  it("很小的图也能处理；页面用的小图由带水印的图缩成，不会放大", async () => {
    const original = await plain(40, 30, "#ffffff").png().toBuffer();
    const marked = await markImage(await save("tiny.png", original), "png", { width: 40, height: 30 }, TEXT);
    expect(await shrinkMarked(marked.body, 480)).toMatchObject({ width: 40, height: 30, contentType: "image/webp" });
  });

  it("文字不同，水印就不同；字体没有的字直接报错，不会画成空框", async () => {
    const path = await save("b.png", await plain(800, 600, "#ffffff").png().toBuffer());
    const size = { width: 800, height: 600 };
    const [first, other] = await Promise.all([
      markImage(path, "png", size, TEXT),
      markImage(path, "png", size, TEXT.replace("001", "002")),
    ]);
    expect(first.body.equals(other.body)).toBe(false);
    await expect(markImage(path, "png", size, "审核稿 \u{1F600}")).rejects.toThrow("不支持的字");
  });
});

async function pdf(encrypted = false): Promise<Buffer> {
  const document = await PDFDocument.create();
  document.addPage([595, 842]).drawRectangle({ x: 50, y: 50, width: 200, height: 80, color: rgb(1, 0, 0) });
  const turned = document.addPage([2384, 1684]);
  turned.setRotation(degrees(90));
  document.addPage([600, 600]).setCropBox(100, 200, 300, 200);
  if (encrypted) document.encrypt({ userPassword: "", ownerPassword: "secret" });
  return Buffer.from(await document.save({ useObjectStreams: false }));
}

describe("PDF 水印（R7-09）", () => {
  it("每一页都有水印，页数、尺寸和旋转不变；水印只存一份", async () => {
    const original = await pdf();
    const marked = await markPdf(original, TEXT);
    const [before, after] = await Promise.all([PDFDocument.load(original), PDFDocument.load(marked)]);
    const shape = (document: PDFDocument) =>
      document.getPages().map((page) => [page.getSize(), page.getCropBox(), page.getRotation().angle]);
    expect(shape(after)).toEqual(shape(before));

    const forms = after.context
      .enumerateIndirectObjects()
      .filter(([, item]) => item instanceof PDFRawStream && item.dict.get(PDFName.of("Subtype")) === PDFName.of("Form"));
    expect(forms).toHaveLength(1);
    for (const page of after.getPages()) {
      const { XObject } = page.node.normalizedEntries();
      expect(XObject.values().map(String)).toContain(String(forms[0]![0]));
    }
    expect(marked.length - original.length).toBeLessThan(60_000);
  });

  it("上传时就能查出加不了水印的 PDF，并说明原因", async () => {
    const good = await pdf();
    expect(await pdfProblem(good)).toBeNull();
    expect(await pdfProblem(await pdf(true))).toContain("设了密码或限制编辑");
    expect(await pdfProblem(good.subarray(0, good.length / 2))).toContain("不完整");
    expect(await pdfProblem(Buffer.from("%PDF-1.7\n没有内容\n%%EOF"))).toContain("不完整");
  });
});
