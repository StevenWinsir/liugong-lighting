import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { cacheTags, publicContentLife } from "@/config/cache";
import {
  getHomeWorks,
  getWork,
  listFaqs,
  listPublicWorkSlugs,
  listServices,
  listWorkFacets,
  listWorks,
  type WorkListQuery,
} from "@/modules/content";

/**
 * 官网公开内容的缓存读取。每个函数登记自己依赖的标签，内容改动后由 Worker 按标签刷新（handoff 4.6）。
 * 标签越窄越好：改一个作品只让它自己和作品列表失效，改服务项不影响作品页。
 */

export async function getCachedServices() {
  "use cache";
  cacheTag(cacheTags.services);
  cacheLife(publicContentLife);
  return listServices();
}

export async function getCachedFaqs() {
  "use cache";
  cacheTag(cacheTags.faqs);
  cacheLife(publicContentLife);
  return listFaqs();
}

export async function getCachedHomeWorks() {
  "use cache";
  cacheTag(cacheTags.works);
  cacheLife(publicContentLife);
  return getHomeWorks();
}

export async function getCachedWorks(query: WorkListQuery) {
  "use cache";
  cacheTag(cacheTags.works);
  cacheLife(publicContentLife);
  return listWorks(query);
}

export async function getCachedWorkFacets() {
  "use cache";
  cacheTag(cacheTags.works);
  cacheLife(publicContentLife);
  return listWorkFacets();
}

export async function getCachedWorkSlugs() {
  "use cache";
  cacheTag(cacheTags.works);
  cacheLife(publicContentLife);
  return listPublicWorkSlugs();
}

export async function getCachedWork(slug: string) {
  "use cache";
  cacheTag(cacheTags.work(slug));
  cacheLife(publicContentLife);
  return getWork(slug);
}
