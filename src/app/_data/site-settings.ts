import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { cacheTags, publicContentLife } from "@/config/cache";
import { getSiteSettings } from "@/modules/content";

export async function getCachedSiteSettings() {
  "use cache";
  cacheTag(cacheTags.siteSettings);
  cacheLife(publicContentLife);
  return getSiteSettings();
}
