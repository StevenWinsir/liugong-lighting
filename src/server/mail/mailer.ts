import nodemailer from "nodemailer";
import { LOG_MAIL_URL } from "@/config/env";
import { mailLimits } from "@/config/limits";
import { site } from "@/config/site";
import { getLogger } from "../logger";
import { renderMail, type MailContent } from "./templates";

export type SendOptions = {
  /** 业务方的投递编号，写进邮件的 Message-ID，便于向邮件服务商查询 */
  reference?: string;
};
/** 返回邮件服务给出的回执 */
type Channel = {
  send: (to: string, content: MailContent, options?: SendOptions) => Promise<string>;
};

/** 日志通道：只用于本机和测试环境，环境变量校验保证生产环境用不了它。 */
const logChannel: Channel = {
  async send(to, content) {
    const { subject, text } = renderMail(content);
    getLogger().info({ to }, `【日志通道，未真正发送】${subject}\n${text}`);
    return "日志通道，未真正发送";
  },
};

function smtpChannel(url: string, from: string): Channel {
  const { protocol, hostname, port, username, password } = new URL(url);
  const secure = protocol === "smtps:";
  const timeout = mailLimits.sendTimeoutMs;
  const transport = nodemailer.createTransport({
    host: hostname,
    port: Number(port) || (secure ? 465 : 25),
    secure,
    ...(username && {
      auth: { user: decodeURIComponent(username), pass: decodeURIComponent(password) },
    }),
    connectionTimeout: timeout,
    greetingTimeout: timeout,
    socketTimeout: timeout,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    async send(to, content, { reference } = {}) {
      let timer: NodeJS.Timeout | undefined;
      try {
        const message = {
          from: { name: site.name, address: from },
          to,
          ...(reference && { messageId: `<${reference}@${from.slice(from.indexOf("@") + 1)}>` }),
          ...renderMail(content),
        };
        const { response } = await Promise.race([
          transport.sendMail(message),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("邮件发送超时")), timeout);
          }),
        ]);
        return response;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

type MailerOptions = { primaryUrl: string; backupUrl?: string; from: string };

/**
 * 主服务失败时立即改用备用服务并告警。主服务连续失败多次后，冷却时间内直接用备用服务，
 * 避免每位客户都先等主服务超时；冷却结束后再试主服务，成功即恢复（handoff 13.4、15.2）。
 */
export function createMailer({ primaryUrl, backupUrl, from }: MailerOptions) {
  const open = (url: string) => (url === LOG_MAIL_URL ? logChannel : smtpChannel(url, from));
  const primary = open(primaryUrl);
  const backup = backupUrl ? open(backupUrl) : undefined;
  let failures = 0;
  let skipPrimaryUntil = 0;
  // 监控脚本按这行统计发送成功率（handoff 20.7），改动时同步 deploy/bin/monitor.sh
  const sent = (channel: "primary" | "backup", subject: string) =>
    getLogger().info({ mail: "sent", channel, subject }, "邮件已交给邮件服务");

  return async function send(
    to: string,
    content: MailContent,
    options?: SendOptions,
  ): Promise<string> {
    const { subject } = content;
    if (!backup || Date.now() >= skipPrimaryUntil) {
      try {
        const receipt = await primary.send(to, content, options);
        failures = 0;
        sent("primary", subject);
        return receipt;
      } catch (error) {
        failures += 1;
        if (failures >= mailLimits.primaryMaxFailures) {
          skipPrimaryUntil = Date.now() + mailLimits.primaryCooldownMs;
        }
        getLogger().error(
          { err: error, alert: "mail_primary_failed", failures, subject },
          backup ? "主邮件服务发送失败，改用备用服务" : "邮件发送失败，没有配置备用服务",
        );
        if (!backup) throw error;
      }
    }
    try {
      const receipt = await backup.send(to, content, options);
      sent("backup", subject);
      return receipt;
    } catch (error) {
      getLogger().error({ err: error, alert: "mail_backup_failed", subject }, "备用邮件服务也发送失败");
      throw error;
    }
  };
}
