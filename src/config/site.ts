/** 网站的固定信息。电话、地址、备案号等由业主维护的内容在 site-settings.ts。 */
export const site = {
  name: "刘工照明工作室",
  defaultTitle: "刘工照明工作室 · 建筑泛光照明设计与施工图深化",
  titleTemplate: "%s · 刘工照明工作室",
  description: "承接建筑泛光照明的灯光方案与效果图、三维建模、施工图深化、照度计算与现场调试。",
  locale: "zh-CN",
  timeZone: "Asia/Shanghai",
  copyrightHolder: "刘工照明工作室",
} as const;

/** Logo 文件，放在 public/brand，使用规范见 handoff 6.3。 */
export const brandAssets = {
  horizontal: { src: "/brand/logo-horizontal.svg", width: 478, height: 96, alt: site.name },
  horizontalReversed: {
    src: "/brand/logo-horizontal-reversed.svg",
    width: 478,
    height: 96,
    alt: site.name,
  },
  mark: { src: "/brand/logo-mark.svg", width: 96, height: 96, alt: site.name },
  markReversed: { src: "/brand/logo-mark-reversed.svg", width: 96, height: 96, alt: site.name },
} as const;

/** 页脚备案号的跳转地址（handoff 16.2）。 */
export const filingLinks = {
  icp: "https://beian.miit.gov.cn/",
  police: "https://beian.mps.gov.cn/",
} as const;
