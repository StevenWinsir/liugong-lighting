import { loginLimits } from "@/config/limits";
import { mails } from "@/config/mail";
import { site } from "@/config/site";

/** 只有纯文字和最简单的版式，不放营销内容（handoff 13.4）。这里是登录相关的邮件，业务通知的在 notification 模块。 */
export type MailContent = {
  subject: string;
  paragraphs: readonly string[];
  /** 需要突出显示的验证码 */
  code?: string;
  link?: { label: string; url: string };
};

const IGNORE = "如果不是您本人操作，忽略这封邮件即可，请不要把内容告诉别人。";

export const mailTemplates = {
  loginCode: (code: string): MailContent => ({
    subject: mails.loginCode.subject,
    paragraphs: [`登录验证码如下，${loginLimits.codeTtlMinutes} 分钟内有效。`, IGNORE],
    code,
  }),
  /** 员工或已停用的账号从客户入口获取验证码时发送，页面提示与正常情况完全一致 */
  loginUnavailable: (): MailContent => ({
    subject: mails.loginUnavailable.subject,
    paragraphs: [
      "有人用这个邮箱在客户登录页获取验证码，但该账号不能从客户入口登录，因此没有发送验证码。",
      "工作室成员请从员工登录页进入。如果您是客户，请与我们联系。",
    ],
  }),
  emailChangeCode: (code: string): MailContent => ({
    subject: mails.emailChangeCode.subject,
    paragraphs: [
      `您正在把登录邮箱更换为这个地址，验证码如下，${loginLimits.codeTtlMinutes} 分钟内有效。`,
      IGNORE,
    ],
    code,
  }),
  /** 新邮箱已有账号时发送，页面提示与正常情况完全一致 */
  emailChangeUnavailable: (): MailContent => ({
    subject: mails.emailChangeUnavailable.subject,
    paragraphs: [
      "有人想把登录邮箱更换为这个地址，但它已经有账号，因此没有发送验证码。",
      "如果是您本人操作，请直接用这个邮箱登录；需要合并账号时请与我们联系。",
    ],
  }),
  emailChanged: (): MailContent => ({
    subject: mails.emailChanged.subject,
    paragraphs: [
      "您的登录邮箱已更换，今后请用新邮箱登录，这个地址不能再登录原来的账号。",
      "如果不是您本人操作，请立即与我们联系。",
    ],
  }),
  accountClosed: (): MailContent => ({
    subject: mails.accountClosed.subject,
    paragraphs: [
      "您的账号已经注销，联系方式等个人信息已去除。按法律要求保存的合同、报价、收款和发票记录，会在期满后删除。",
      "今后仍可以用这个邮箱重新登录，会建立一个新的账号，看不到以前的内容。",
      "如果不是您本人操作，请立即与我们联系。",
    ],
  }),
  staffPassword: (name: string, url: string): MailContent => ({
    subject: mails.staffPassword.subject,
    paragraphs: [
      `${name}，您好。请打开下面的链接设置后台登录密码，${loginLimits.staffInviteHours} 小时内有效，只能使用一次。`,
      IGNORE,
    ],
    link: { label: "设置密码", url },
  }),
};

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export function renderMail({ subject, paragraphs, code, link }: MailContent) {
  const [first, ...rest] = paragraphs;
  const text = [
    first,
    ...(code ? [code] : []),
    ...(link ? [`${link.label}：${link.url}`] : []),
    ...rest,
    site.name,
  ].join("\n\n");

  const p = (content: string) => `<p style="margin:0 0 16px">${content}</p>`;
  const html = [
    '<div style="max-width:560px;font:16px/1.75 sans-serif;color:#0e1320">',
    p(escapeHtml(first ?? "")),
    ...(code
      ? [`<p style="margin:0 0 16px;font-size:28px;letter-spacing:4px"><b>${escapeHtml(code)}</b></p>`]
      : []),
    ...(link
      ? [
          p(`<a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a>`),
          p(`链接打不开时，把下面的地址复制到浏览器：<br>${escapeHtml(link.url)}`),
        ]
      : []),
    ...rest.map((item) => p(escapeHtml(item))),
    p(escapeHtml(site.name)),
    "</div>",
  ].join("");
  return { subject, text, html };
}
