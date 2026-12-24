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
  staffTwoFactor: "/staff/two-factor",
  staffPassword: "/staff/set-password",
  portal: "/portal",
  portalAccount: "/portal/account",
  admin: "/admin",
  adminMembers: "/admin/members",
  /** 组件展示页，生产环境不可访问（R2-07） */
  designSystem: "/design-system",
  healthLive: "/api/health/live",
  healthReady: "/api/health/ready",
} as const;

type ProtectedArea = { prefix: string; roles: readonly Role[]; login: string };

/** 按路径前缀要求的角色和对应的登录入口，未列出的路径公开。 */
export const routeRoles: readonly ProtectedArea[] = [
  { prefix: routes.portal, roles: ["customer"], login: routes.login },
  { prefix: routes.admin, roles: ["designer", "admin"], login: routes.staffLogin },
  { prefix: routes.staffTwoFactor, roles: ["designer", "admin"], login: routes.staffLogin },
];

/** 登录页地址，带上登录后要回到的页面。 */
export const loginHref = (login: string, next: string) =>
  `${login}?${new URLSearchParams({ next })}`;
