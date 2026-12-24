import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { cacheTags } from "@/config/cache";
import { getEnv } from "@/config/env";
import { getLogger } from "@/server/logger";

const fixedTags = Object.values(cacheTags).filter((tag) => typeof tag === "string");
const isKnownTag = (tag: string) =>
  fixedTags.some((fixed) => fixed === tag) || tag.startsWith(cacheTags.work(""));
const inputSchema = z.object({ tags: z.array(z.string().max(200).refine(isKnownTag)).min(1).max(100) });

const digest = (value: string) => createHash("sha256").update(value).digest();
/** 先取哈希再比较，长度固定，也不会因逐字比较泄露令牌内容。 */
const isAuthorized = (request: Request) =>
  timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${getEnv().INTERNAL_API_TOKEN}`),
  );

/**
 * 按标签刷新网站缓存，只供 Worker 调用（handoff 4.6）。
 * Nginx 对外一律返回 404；这里再验证令牌，不通过时同样返回 404，不透露接口存在。
 */
export async function POST(request: Request): Promise<Response> {
  if (!isAuthorized(request)) {
    getLogger().warn({ alert: "access_denied" }, "内部接口的令牌不正确");
    return new Response(null, { status: 404 });
  }
  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  // 立即失效：下一位访客就能看到新内容，不先给旧的
  for (const tag of parsed.data.tags) revalidateTag(tag, { expire: 0 });
  getLogger().info({ tags: parsed.data.tags }, "已按标签刷新缓存");
  return Response.json({ ok: true });
}
