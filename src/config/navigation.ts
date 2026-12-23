import { routes } from "./routes";

type NavItem = { label: string; href: string };

/** 官网导航，见 handoff 8.2。 */
export const siteNavigation: readonly NavItem[] = [
  { label: "服务", href: routes.services },
  { label: "作品", href: routes.works },
  { label: "合作流程", href: routes.process },
  { label: "关于", href: routes.about },
];

/** 客户门户导航，见 handoff 8.1。 */
export const portalNavigation: readonly NavItem[] = [
  { label: "概览", href: routes.portal },
  { label: "我的需求", href: `${routes.portal}/inquiries` },
  { label: "报价", href: `${routes.portal}/quotes` },
  { label: "项目", href: `${routes.portal}/projects` },
  { label: "消息", href: `${routes.portal}/messages` },
  { label: "账户", href: `${routes.portal}/account` },
];

/** 工作室后台导航，见 handoff 8.1。 */
export const adminNavigation: readonly NavItem[] = [
  { label: "工作台", href: routes.admin },
  { label: "询单", href: `${routes.admin}/inquiries` },
  { label: "客户", href: `${routes.admin}/customers` },
  { label: "报价", href: `${routes.admin}/quotes` },
  { label: "项目", href: `${routes.admin}/projects` },
  { label: "内容", href: `${routes.admin}/content` },
  { label: "文件", href: `${routes.admin}/files` },
  { label: "收款", href: `${routes.admin}/payments` },
  { label: "成员", href: `${routes.admin}/members` },
  { label: "设置", href: `${routes.admin}/settings` },
  { label: "审计", href: `${routes.admin}/audit` },
];
