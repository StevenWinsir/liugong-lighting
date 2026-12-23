import { isIP } from "node:net";

/**
 * 真实来源 IP。只认 Nginx 写入的 X-Real-IP：Nginx 每次都用真实地址覆盖它，且程序只监听本机，
 * 外部无法伪造（handoff 13.6）。X-Forwarded-For 可能含多个地址，不使用。
 * 本机开发没有 Nginx，一律视为本机地址。
 */
export function getClientIp(headers: Headers): string {
  const value = headers.get("x-real-ip")?.trim() ?? "";
  return isIP(value) ? value : "127.0.0.1";
}
