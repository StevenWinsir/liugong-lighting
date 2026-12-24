import { mails } from "@/config/mail";
import type { NotificationEvent, NotificationParams } from "@/config/notifications";
import type { MailContent } from "@/server/mail";

type Copy = {
  title: string;
  body: string;
};

/** 站内和群消息的文字。只写编号和摘要，不写联系方式，不放图纸链接（handoff 15.3）。 */
const copies: Record<NotificationEvent, (params: NotificationParams) => Copy> = {
  inquirySubmitted: ({ number, summary }) => ({ title: `新询单 ${number}`, body: summary }),
  inquiryNeedsInfo: ({ number, summary }) => ({
    title: `需求 ${number} 需要补充资料`,
    body: summary,
  }),
  quoteReceived: ({ number, summary }) => ({ title: `您有一份新报价 ${number}`, body: summary }),
  quoteAnswered: ({ number, summary }) => ({ title: `报价 ${number} 客户已答复`, body: summary }),
  deliverableReview: ({ number, summary }) => ({
    title: `项目 ${number} 有成果待您审核`,
    body: summary,
  }),
  deliverableAnswered: ({ number, summary }) => ({
    title: `项目 ${number} 的成果客户已答复`,
    body: summary,
  }),
  projectMessage: ({ number, summary, count = 1 }) => ({
    title: count > 1 ? `项目 ${number} 有 ${count} 条新留言` : `项目 ${number} 有新留言`,
    body: summary,
  }),
  paymentRecorded: ({ number, summary }) => ({ title: `项目 ${number} 收款已登记`, body: summary }),
  systemFailure: ({ number, summary, count = 1 }) => ({
    title: count > 1 ? `【系统异常】${number}，近一小时共 ${count} 次` : `【系统异常】${number}`,
    body: summary,
  }),
};

export const copyFor = (event: NotificationEvent, params: NotificationParams): Copy =>
  copies[event](params);

export const groupMessage = (event: NotificationEvent, params: NotificationParams): string => {
  const { title, body } = copyFor(event, params);
  return `${title}\n${body}`;
};

type MailTemplate = {
  subject: string;
  lead: (params: NotificationParams) => string;
  /** 引导去哪里查看 */
  action: string;
};

const mailTemplates: Partial<Record<NotificationEvent, MailTemplate>> = {
  inquirySubmitted: {
    subject: mails.inquiryReceipt.subject,
    lead: ({ number }) => `您的需求我们已经收到，编号 ${number}。`,
    action: "用收到这封邮件的邮箱登录，可以随时查看进度",
  },
  inquiryNeedsInfo: {
    subject: mails.inquiryNeedsInfo.subject,
    lead: ({ number }) => `您的需求 ${number} 还需要补充一些资料，补齐后我们会继续评估。`,
    action: "登录后补充资料",
  },
  quoteReceived: {
    subject: mails.quoteReceived.subject,
    lead: ({ number }) => `您的报价 ${number} 已经准备好。`,
    action: "登录后查看明细并答复",
  },
  deliverableReview: {
    subject: mails.deliverableReview.subject,
    lead: ({ number }) => `项目 ${number} 有新的成果，请您审核。`,
    action: "登录后查看成果，确认或提出修改意见",
  },
  projectMessage: {
    subject: mails.projectMessage.subject,
    lead: ({ number, count = 1 }) => `项目 ${number} 有 ${count} 条新留言。`,
    action: "登录后查看并回复",
  },
  paymentRecorded: {
    subject: mails.paymentRecorded.subject,
    lead: ({ number }) => `项目 ${number} 的一笔款项已经登记。`,
    action: "登录后查看收款明细",
  },
};

/** 邮件只写摘要和登录入口，不附图纸，也不放能直接下载的链接。 */
export function mailFor(
  event: NotificationEvent,
  params: NotificationParams,
  loginUrl: string,
): MailContent {
  const template = mailTemplates[event];
  if (!template) throw new Error(`事件 ${event} 没有邮件模板`);
  return {
    subject: template.subject,
    paragraphs: [template.lead(params), params.summary],
    link: { label: template.action, url: loginUrl },
  };
}
