import { site } from "./site";

/** 邮件用途、标题与模板的对应关系。登录相关的模板在 src/server/mail，其余在 notification 模块。 */
export const mails = {
  loginCode: { subject: `${site.name}登录验证码`, template: "login-code" },
  loginUnavailable: { subject: `${site.name}登录提醒`, template: "login-unavailable" },
  emailChangeCode: { subject: `${site.name}更换邮箱验证码`, template: "email-change-code" },
  emailChangeUnavailable: {
    subject: `${site.name}更换邮箱提醒`,
    template: "email-change-unavailable",
  },
  emailChanged: { subject: `${site.name}：登录邮箱已更换`, template: "email-changed" },
  accountClosed: { subject: `${site.name}：账号已注销`, template: "account-closed" },
  staffPassword: { subject: `${site.name}：设置后台登录密码`, template: "staff-password" },
  inquiryReceipt: { subject: `${site.name}已收到您的需求`, template: "inquiry-receipt" },
  inquiryNeedsInfo: { subject: `${site.name}：您的需求需要补充资料`, template: "inquiry-needs-info" },
  worksStatement: { subject: `${site.name}作品说明`, template: "works-statement" },
  quoteReceived: { subject: `${site.name}：您有一份新报价`, template: "quote-received" },
  quoteReminder: { subject: `${site.name}：您的报价快到期了`, template: "quote-reminder" },
  deliverableReview: { subject: `${site.name}：有成果待您审核`, template: "deliverable-review" },
  deliverableReminder: {
    subject: `${site.name}：有成果还在等您审核`,
    template: "deliverable-reminder",
  },
  projectMessage: { subject: `${site.name}：项目有新留言`, template: "project-message" },
  finalReleased: { subject: `${site.name}：正式版可以下载了`, template: "final-released" },
  paymentRecorded: { subject: `${site.name}：收款已登记`, template: "payment-recorded" },
} as const satisfies Record<string, { subject: string; template: string }>;
