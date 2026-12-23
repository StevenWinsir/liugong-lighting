import { site } from "./site";

/** 邮件用途、标题与模板的对应关系。模板在 R3、R4 实现。 */
export const mails = {
  loginCode: { subject: `${site.name}登录验证码`, template: "login-code" },
  inquiryReceipt: { subject: `${site.name}已收到您的需求`, template: "inquiry-receipt" },
  inquiryNeedsInfo: { subject: `${site.name}：您的需求需要补充资料`, template: "inquiry-needs-info" },
  worksStatement: { subject: `${site.name}作品说明`, template: "works-statement" },
  quoteReceived: { subject: `${site.name}：您有一份新报价`, template: "quote-received" },
  deliverableReview: { subject: `${site.name}：有成果待您审核`, template: "deliverable-review" },
  projectMessage: { subject: `${site.name}：项目有新留言`, template: "project-message" },
  paymentRecorded: { subject: `${site.name}：收款已登记`, template: "payment-recorded" },
} as const satisfies Record<string, { subject: string; template: string }>;
