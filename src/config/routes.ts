export type Role = "customer" | "designer" | "admin";

/** 全部页面路径。页面随各轮次建立，路径在这里先行固定（handoff 8.1）。 */
export const routes = {
  home: "/",
  services: "/services",
  works: "/works",
  about: "/about",
  process: "/process",
  inquiry: "/inquiry",
  inquirySuccess: "/inquiry/success",
  privacy: "/privacy",
  terms: "/terms",
  login: "/login",
  staffLogin: "/staff/login",
  portal: "/portal",
  admin: "/admin",
  /** 组件展示页，生产环境不可访问（R2-07） */
  designSystem: "/design-system",
  healthLive: "/api/health/live",
  healthReady: "/api/health/ready",
} as const;

/** 按路径前缀要求的角色，未列出的路径公开。权限判断在 R3 的 identity 模块实现。 */
export const routeRoles: ReadonlyArray<{ prefix: string; roles: readonly Role[] }> = [
  { prefix: routes.portal, roles: ["customer"] },
  { prefix: routes.admin, roles: ["designer", "admin"] },
];
