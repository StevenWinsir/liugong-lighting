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
  portalInquiries: "/portal/inquiries",
  portalQuotes: "/portal/quotes",
  portalProjects: "/portal/projects",
  portalMessages: "/portal/messages",
  portalAccount: "/portal/account",
  /** 我们保存了哪些个人信息、下载副本、注销账号（R8-07） */
  portalPersonalData: "/portal/account/personal-data",
  admin: "/admin",
  adminInquiries: "/admin/inquiries",
  adminInquiryNew: "/admin/inquiries/new",
  adminQuotes: "/admin/quotes",
  adminProjects: "/admin/projects",
  adminCustomers: "/admin/customers",
  /** 内容管理首页就是作品列表 */
  adminContent: "/admin/content",
  adminWorkNew: "/admin/content/works/new",
  adminServices: "/admin/content/services",
  adminFaqs: "/admin/content/faqs",
  adminSettings: "/admin/settings",
  adminMembers: "/admin/members",
  adminPayments: "/admin/payments",
  /** 经营看板与数据导出 */
  adminReports: "/admin/reports",
  adminAudit: "/admin/audit",
  adminFiles: "/admin/files",
  adminJobs: "/admin/jobs",
  /** 组件展示页，生产环境不可访问（R2-07） */
  designSystem: "/design-system",
  /** 上传、下载、通知的调试页，同样只在非生产环境可见（R4） */
  designServices: "/design-system/services",
  /** 上传与下载接口，路径带文件编号，见 fileHref */
  uploads: "/api/uploads",
  /** 导出 Excel，只有管理员能用，见 exportHref */
  exports: "/api/exports",
  /** 客户下载自己的个人信息副本 */
  personalData: "/api/personal-data",
  files: "/api/files",
  /** 只供 Worker 调用，Nginx 禁止外网访问 /api/internal/ */
  internalRevalidate: "/api/internal/revalidate",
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

/** 一个文件的下载、在线查看和缩略图地址。每次访问都重新检查权限。 */
export const fileHref = {
  download: (id: string) => `${routes.files}/${id}/download`,
  preview: (id: string) => `${routes.files}/${id}/download?mode=inline`,
  thumbnail: (id: string) => `${routes.files}/${id}/thumbnail`,
  /** 审核稿的大图，只有成果预览版有 */
  reviewImage: (id: string) => `${routes.files}/${id}/thumbnail?size=large`,
};

export const exportHref = (kind: string) => `${routes.exports}/${kind}`;
export const workHref = (slug: string) => `${routes.works}/${slug}`;
export const serviceHref = (slug: string) => `${routes.services}/${slug}`;
/** 从作品进入需求表单，带上建筑类型（handoff 9.8）。 */
export const inquiryHref = (buildingType: string) =>
  `${routes.inquiry}?${new URLSearchParams({ building: buildingType })}`;
export const adminInquiryHref = (id: string) => `${routes.adminInquiries}/${id}`;
export const adminInquiryEditHref = (id: string) => `${adminInquiryHref(id)}/edit`;
export const portalInquiryHref = (id: string) => `${routes.portalInquiries}/${id}`;
export const adminQuoteHref = (id: string) => `${routes.adminQuotes}/${id}`;
export const adminQuoteEditHref = (id: string) => `${adminQuoteHref(id)}/edit`;
export const portalQuoteHref = (id: string) => `${routes.portalQuotes}/${id}`;
export const adminProjectHref = (id: string) => `${routes.adminProjects}/${id}`;
export const adminProjectFinanceHref = (id: string) => `${adminProjectHref(id)}/finance`;
export const adminContractHref = (id: string) => `${adminProjectFinanceHref(id)}/contract`;
export const adminDeliverableHref = (projectId: string, id: string) =>
  `${adminProjectHref(projectId)}/deliverables/${id}`;
export const portalProjectHref = (id: string) => `${routes.portalProjects}/${id}`;
export const portalDeliverableHref = (projectId: string, id: string) =>
  `${portalProjectHref(projectId)}/deliverables/${id}`;
export const adminWorkHref = (id: string) => `${routes.adminContent}/works/${id}`;
export const adminWorkPreviewHref = (id: string) => `${adminWorkHref(id)}/preview`;
export const adminServiceHref = (id: string) => `${routes.adminServices}/${id}`;
export const adminCustomerHref = (id: string) => `${routes.adminCustomers}/${id}`;
