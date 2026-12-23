/** 缓存标签与时长，见 handoff 4.6。禁止在别处手写标签字符串。 */
export const cacheTags = {
  siteSettings: "site-settings",
  services: "services",
  works: "works",
  work: (slug: string) => `work:${slug}`,
  faqs: "faqs",
} as const;

/** 公开内容靠标签主动失效，时长只是兜底。单位：秒。 */
export const publicContentLife = { stale: 300, revalidate: 3_600, expire: 86_400 } as const;
