import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { getEnv } from "@/config/env";
import { routes, serviceHref, workHref } from "@/config/routes";
import { getCachedServices, getCachedWorkSlugs } from "./_data/content";

/** 全部公开页面。提交需求页在 R6 上线表单后再加入。 */
const staticPaths = [
  routes.home,
  routes.services,
  routes.works,
  routes.process,
  routes.about,
  routes.privacy,
  routes.terms,
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [services, works] = await Promise.all([getCachedServices(), getCachedWorkSlugs()]);
  const base = getEnv().APP_BASE_URL;
  return [
    ...staticPaths.map((path) => ({ path })),
    ...services.map(({ slug, updatedAt }) => ({ path: serviceHref(slug), updatedAt })),
    ...works.map(({ slug, updatedAt }) => ({ path: workHref(slug), updatedAt })),
  ].map(({ path, ...rest }) => ({
    url: new URL(path, base).href,
    ...("updatedAt" in rest && { lastModified: rest.updatedAt }),
  }));
}
