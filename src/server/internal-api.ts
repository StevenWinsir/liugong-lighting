import { getEnv } from "@/config/env";
import { routes } from "@/config/routes";

/** 由 Worker 调用：让网站按标签刷新缓存。两个进程的内存不共享，只能通过接口通知（handoff 4.6）。 */
export async function refreshWebCache(tags: readonly string[]): Promise<void> {
  const env = getEnv();
  const response = await fetch(new URL(routes.internalRevalidate, env.INTERNAL_API_URL ?? env.APP_BASE_URL), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.INTERNAL_API_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ tags }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`刷新网站缓存失败，网站返回 ${response.status}`);
}
