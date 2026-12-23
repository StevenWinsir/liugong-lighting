/**
 * 登录后要回到的地址。只接受站内、且属于本次登录对应区域的路径，否则回到该区域首页。
 * 用标准解析器还原后再判断，能识别 //evil.com、/\evil.com、含换行或 .. 的写法。
 */
export function safeReturnPath(next: unknown, area: string): string {
  if (typeof next !== "string" || !next.startsWith("/")) return area;
  const base = "http://site.invalid";
  const url = URL.parse(next, base);
  if (!url || url.origin !== base) return area;
  const inArea = url.pathname === area || url.pathname.startsWith(`${area}/`);
  return inArea ? url.pathname + url.search + url.hash : area;
}
