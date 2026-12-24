import sharp from "sharp";

const pad = (head: Buffer | string, size = 64) =>
  Buffer.concat([Buffer.from(head as string, "latin1"), Buffer.alloc(size)]);
const box = (brand: string) =>
  Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}\0\0\0\0${brand}mif1`.slice(0, 20), "latin1"), Buffer.alloc(40)]);

/** 每种格式一个最小的开头，用来验证文件头识别 */
export const samples: Record<string, Buffer> = {
  jpg: pad("\xff\xd8\xff\xe0"),
  png: pad("\x89PNG\r\n\x1a\n"),
  webp: pad("RIFF\0\0\0\0WEBPVP8 "),
  heic: box("heic"),
  mp4: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom\0\0\x02\0isommp42", "latin1"), Buffer.alloc(40)]),
  pdf: pad("%PDF-1.7\n"),
  dwg: pad("AC1032"),
  dxf: Buffer.from("999\r\n由测试生成\r\n  0\r\nSECTION\r\n  2\r\nHEADER\r\n"),
  skp: Buffer.concat([Buffer.from([0xff, 0xfe, 0xff, 0x0e]), Buffer.from("SketchUp Model", "utf16le"), Buffer.alloc(32)]),
  "3ds": Buffer.concat([Buffer.from([0x4d, 0x4d, 0x40, 0, 0, 0]), Buffer.alloc(58)]),
  max: pad("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"),
  rvt: pad("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"),
  ifc: Buffer.from("ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition'),'2;1');\n"),
  ies: Buffer.from("IESNA:LM-63-2002\r\n[TEST] 1\r\nTILT=NONE\r\n1 1000 1 37 1\r\n"),
  ldt: Buffer.from("某灯具厂\r\n1\r\n1\r\n24\r\n15\r\n37\r\n5\r\n"),
  xlsx: pad("PK\x03\x04"),
  docx: pad("PK\x03\x04"),
  zip: pad("PK\x03\x04"),
  rar: pad("Rar!\x1a\x07\x01\0"),
  "7z": pad("7z\xbc\xaf\x27\x1c"),
};

/** Windows 可执行文件的开头 */
export const executable = pad("MZ\x90\0\x03\0\0\0\x04\0\0\0\xff\xff\0\0", 2048);

/** 一张真实的照片：竖拍（需旋转 90 度），带拍摄位置 */
export const photo = (width = 1200, height = 800): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: { r: 20, g: 30, b: 60 } } })
    .composite([
      {
        input: { create: { width: 200, height: 200, channels: 3, background: { r: 245, g: 165, b: 36 } } },
        left: 0,
        top: 0,
      },
    ])
    .withExif({
      IFD0: { Make: "TestCamera", Orientation: "6" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "22/1 32/1 0/1" },
    })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
