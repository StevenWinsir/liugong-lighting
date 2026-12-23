import { readFileSync } from "node:fs";

let cached: string | null | undefined;

/** 当前版本标识，由发布脚本写入 RELEASE 文件；本机开发没有该文件时为 null。 */
export function getRelease(): string | null {
  if (cached === undefined) {
    try {
      cached = readFileSync("RELEASE", "utf8").trim() || null;
    } catch {
      cached = null;
    }
  }
  return cached;
}
