import type { Ability } from "./permissions";
import { routes } from "./routes";

export type NavItem = {
  label: string;
  href: string;
  /** 路径是其他栏目的前缀时，只有完全一致才算当前栏目 */
  exact?: boolean;
};

/** 官网导航，见 handoff 8.2。 */
export const siteNavigation: readonly NavItem[] = [
  { label: "服务", href: routes.services },
  { label: "作品", href: routes.works },
  { label: "合作流程", href: routes.process },
  { label: "关于", href: routes.about },
];

/** 页脚的协议链接。 */
export const legalNavigation: readonly NavItem[] = [
  { label: "隐私政策", href: routes.privacy },
  { label: "用户协议", href: routes.terms },
];

/** 客户门户导航，见 handoff 8.1。 */
export const portalNavigation: readonly NavItem[] = [
  { label: "概览", href: routes.portal, exact: true },
  { label: "我的需求", href: routes.portalInquiries },
  { label: "报价", href: routes.portalQuotes },
  { label: "项目", href: routes.portalProjects },
  { label: "消息", href: routes.portalMessages },
  { label: "账户", href: routes.portalAccount },
];

export type AdminNavIcon =
  | "dashboard"
  | "reports"
  | "inquiries"
  | "customers"
  | "quotes"
  | "projects"
  | "content"
  | "files"
  | "payments"
  | "members"
  | "settings"
  | "jobs"
  | "audit";
export type AdminNavItem = NavItem & {
  icon: AdminNavIcon;
  /** 需要的权限；没有权限的人看不到该栏目，直接访问也会被拒绝 */
  ability?: Ability;
};

/** 工作室后台导航，见 handoff 8.1。图标用于侧栏折叠后辨认。 */
export const adminNavigation: readonly AdminNavItem[] = [
  { label: "工作台", href: routes.admin, exact: true, icon: "dashboard" },
  { label: "询单", href: routes.adminInquiries, icon: "inquiries", ability: "inquiry.view" },
  { label: "客户", href: routes.adminCustomers, icon: "customers", ability: "profile.manage" },
  { label: "报价", href: routes.adminQuotes, icon: "quotes", ability: "quote.draft" },
  { label: "项目", href: routes.adminProjects, icon: "projects", ability: "project.view" },
  { label: "内容", href: routes.adminContent, icon: "content", ability: "content.manage" },
  { label: "文件", href: routes.adminFiles, icon: "files", ability: "content.manage" },
  { label: "收款", href: routes.adminPayments, icon: "payments", ability: "finance.manage" },
  { label: "看板", href: routes.adminReports, icon: "reports", ability: "finance.manage" },
  { label: "成员", href: routes.adminMembers, icon: "members", ability: "member.manage" },
  { label: "设置", href: routes.adminSettings, icon: "settings", ability: "content.manage" },
  { label: "任务", href: routes.adminJobs, icon: "jobs", ability: "content.manage" },
  { label: "审计", href: routes.adminAudit, icon: "audit", ability: "audit.view" },
];
