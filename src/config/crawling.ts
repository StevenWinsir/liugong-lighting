import type { Env } from "./env";
import { routes } from "./routes";

/** 不允许搜索引擎抓取的路径（handoff 8.3）。页面自身另有 noindex，这里减少无谓的抓取。 */
export const privatePaths = [
  routes.portal,
  routes.admin,
  routes.login,
  "/staff",
  "/api",
  routes.designSystem,
] as const;

/** 爬虫规则：只有正式环境允许收录，本机和测试环境全站禁止。 */
export function crawlRules({ APP_ENV, APP_BASE_URL }: Pick<Env, "APP_ENV" | "APP_BASE_URL">) {
  if (APP_ENV !== "production") return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...privatePaths] },
    sitemap: new URL("/sitemap.xml", APP_BASE_URL).href,
  };
}
