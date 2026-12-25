import { crc32, inflateRawSync } from "node:zlib";
import { expect } from "vitest";

/** 按目录逐个取出 zip 里的文件，并核对校验值 */
export function unzip(body: Buffer): Record<string, string> {
  const end = body.length - 22;
  expect(body.toString("latin1", end, end + 4)).toBe("PK\x05\x06");
  const files: Record<string, string> = {};
  let at = body.readUInt32LE(end + 16);
  for (let left = body.readUInt16LE(end + 10); left > 0; left -= 1) {
    const [crc, packed, size, name] = [16, 20, 24].map((o) => body.readUInt32LE(at + o)).concat(body.readUInt16LE(at + 28));
    const local = body.readUInt32LE(at + 42);
    const key = body.toString("utf8", at + 46, at + 46 + name!);
    const start = local + 30 + body.readUInt16LE(local + 26);
    const data = inflateRawSync(body.subarray(start, start + packed!));
    expect(data.length).toBe(size);
    expect(crc32(data)).toBe(crc);
    files[key] = data.toString();
    at += 46 + name!;
  }
  return files;
}
