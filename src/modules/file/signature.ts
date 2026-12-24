import type { FileFormat } from "@/config/upload";

/** 识别类型需要读取的字节数。文本格式的特征可能在注释之后，所以多读一些。 */
export const SIGNATURE_BYTES = 4096;

const startsWith = (head: Buffer, ...bytes: number[]) =>
  bytes.every((byte, index) => head[index] === byte);
const ascii = (head: Buffer, start: number, end: number) => head.toString("latin1", start, end);

/** ISO 媒体容器：第 5 至 8 字节为 ftyp，其后是品牌。heic 与 mp4 靠品牌区分。 */
const HEIC_BRANDS = ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"];
function mediaBrands(head: Buffer): string[] {
  if (ascii(head, 4, 8) !== "ftyp") return [];
  const end = Math.min(head.readUInt32BE(0), head.length, 256);
  const brands = [ascii(head, 8, 12)];
  for (let offset = 16; offset + 4 <= end; offset += 4) brands.push(ascii(head, offset, offset + 4));
  return brands;
}

const isZip = (head: Buffer) =>
  startsWith(head, 0x50, 0x4b) && [0x0304, 0x0506].includes(head.readUInt16BE(2));
const isOleDocument = (head: Buffer) =>
  startsWith(head, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);

/** 纯文本格式：不能含有二进制内容。返回去掉开头 BOM 的行。 */
function textLines(head: Buffer): string[] | null {
  if (head.includes(0)) return null;
  return ascii(head, 0, head.length)
    .replace(/^\xef\xbb\xbf/, "")
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim());
}

const isNumberIn = (text: string | undefined, min: number, max: number) =>
  text !== undefined && /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max;

/** 每种格式的文件头特征。只要文件名和内容对不上就拒绝，例如把程序改名为 jpg。 */
const signatures: Record<FileFormat, (head: Buffer) => boolean> = {
  jpg: (head) => startsWith(head, 0xff, 0xd8, 0xff),
  png: (head) => startsWith(head, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  webp: (head) => ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WEBP",
  heic: (head) => mediaBrands(head).some((brand) => HEIC_BRANDS.includes(brand)),
  mp4: (head) => {
    const brands = mediaBrands(head);
    return brands.length > 0 && !brands.some((brand) => HEIC_BRANDS.includes(brand));
  },
  pdf: (head) => head.subarray(0, 1024).includes("%PDF-"),
  dwg: (head) => /^AC1[0-9.]/.test(ascii(head, 0, 6)),
  dxf: (head) => {
    if (ascii(head, 0, 22) === "AutoCAD Binary DXF\r\n\x1a\0") return true;
    const lines = textLines(head);
    // 组码与内容成对出现：开头可以有注释（999），第一个正式内容必须是 SECTION
    for (let i = 0; lines && i + 1 < lines.length; i += 2) {
      if (lines[i] === "0") return lines[i + 1] === "SECTION";
      if (lines[i] !== "999") return false;
    }
    return false;
  },
  skp: (head) =>
    startsWith(head, 0xff, 0xfe, 0xff, 0x0e) &&
    head.toString("utf16le", 4, 32).startsWith("SketchUp Model"),
  "3ds": (head) => startsWith(head, 0x4d, 0x4d) && head.length >= 6 && head.readUInt32LE(2) > 6,
  max: isOleDocument,
  rvt: isOleDocument,
  ifc: (head) => textLines(head)?.some((line) => line.startsWith("ISO-10303-21")) ?? false,
  ies: (head) =>
    textLines(head)?.some((line) => /^(IESNA|TILT=)/.test(line)) ?? false,
  /** EULUMDAT 没有标识，按固定位置的取值判断：第 2 行光源类型 1 至 3，第 3 行对称方式 0 至 4 */
  ldt: (head) => {
    const lines = textLines(head);
    return lines !== null && isNumberIn(lines[1], 1, 3) && isNumberIn(lines[2], 0, 4);
  },
  xlsx: isZip,
  docx: isZip,
  zip: isZip,
  rar: (head) => startsWith(head, 0x52, 0x61, 0x72, 0x21, 0x1a, 0x07),
  "7z": (head) => startsWith(head, 0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c),
};

export function matchesFormat(format: string, head: Buffer): boolean {
  // 不足 12 字节的文件不可能是任何一种受支持的格式
  return head.length >= 12 && format in signatures && signatures[format as FileFormat](head);
}

const contentTypes: Record<FileFormat, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  mp4: "video/mp4",
  pdf: "application/pdf",
  dwg: "image/vnd.dwg",
  dxf: "image/vnd.dxf",
  skp: "application/octet-stream",
  "3ds": "application/octet-stream",
  max: "application/octet-stream",
  rvt: "application/octet-stream",
  ifc: "application/octet-stream",
  ies: "application/octet-stream",
  ldt: "application/octet-stream",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  zip: "application/zip",
  rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed",
};

/** 下载时的类型由扩展名决定，不使用浏览器上传时自称的类型。 */
export const contentTypeOf = (format: string): string =>
  contentTypes[format as FileFormat] ?? "application/octet-stream";

/** 浏览器能直接打开的格式。 */
export const isPreviewable = (format: string): boolean =>
  ["jpg", "png", "webp", "pdf", "mp4"].includes(format);

/** 能生成缩略图的格式。heic 的解码器有专利限制，图片库不提供，只能下载查看。 */
export const isProcessableImage = (format: string): boolean => ["jpg", "png", "webp"].includes(format);
