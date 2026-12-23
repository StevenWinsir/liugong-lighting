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
  { label: "我的需求", href: `${routes.portal}/inquiries` },
  { label: "报价", href: `${routes.portal}/quotes` },
  { label: "项目", href: `${routes.portal}/projects` },
  { label: "消息", href: `${routes.portal}/messages` },
  { label: "账户", href: `${routes.portal}/account` },
];

export type AdminNavIcon =
  | "dashboard"
  | "inquiries"
  | "customers"
  | "quotes"
  | "projects"
  | "content"
  | "files"
  | "payments"
  | "members"
  | "settings"
  | "audit";
export type AdminNavItem = NavItem & { icon: AdminNavIcon };

/** 工作室后台导航，见 handoff 8.1。图标用于侧栏折叠后辨认。 */
export const adminNavigation: readonly AdminNavItem[] = [
  { label: "工作台", href: routes.admin, exact: true, icon: "dashboard" },
  { label: "询单", href: `${routes.admin}/inquiries`, icon: "inquiries" },
  { label: "客户", href: `${routes.admin}/customers`, icon: "customers" },
  { label: "报价", href: `${routes.admin}/quotes`, icon: "quotes" },
  { label: "项目", href: `${routes.admin}/projects`, icon: "projects" },
  { label: "内容", href: `${routes.admin}/content`, icon: "content" },
  { label: "文件", href: `${routes.admin}/files`, icon: "files" },
  { label: "收款", href: `${routes.admin}/payments`, icon: "payments" },
  { label: "成员", href: `${routes.admin}/members`, icon: "members" },
  { label: "设置", href: `${routes.admin}/settings`, icon: "settings" },
  { label: "审计", href: `${routes.admin}/audit`, icon: "audit" },
];
