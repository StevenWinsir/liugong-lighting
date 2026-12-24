import { getEnv } from "@/config/env";
import { AppError } from "../errors";
import { createMailer, type SendOptions } from "./mailer";
import type { MailContent } from "./templates";

export { mailTemplates, type MailContent } from "./templates";

let mailer: ReturnType<typeof createMailer> | undefined;

/** 发送一封邮件，返回邮件服务的回执。两个通道都失败时抛出可以直接给用户看的错误，技术细节只进日志。 */
export async function sendMail(
  to: string,
  content: MailContent,
  options?: SendOptions,
): Promise<string> {
  const env = getEnv();
  mailer ??= createMailer({
    primaryUrl: env.MAIL_PRIMARY_URL,
    backupUrl: env.MAIL_BACKUP_URL,
    from: env.MAIL_FROM,
  });
  try {
    return await mailer(to, content, options);
  } catch (error) {
    throw new AppError("unavailable", "邮件暂时发不出去，请过几分钟再试，或直接打电话给我们。", {
      cause: error,
    });
  }
}

/** 发件人地址，显示在“没收到验证码”的提示里。 */
export const getMailFrom = () => getEnv().MAIL_FROM;
