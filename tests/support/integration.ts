import { expect } from "vitest";
import { createCosServer } from "./cos";
import { testMailPort } from "./env";
import { TestMailServer } from "./mail-server";

export const mailServer = new TestMailServer();
export const startMail = () => mailServer.start(testMailPort);
export const cosServer = createCosServer("integration");

/** 从最近一封邮件里取验证码 */
export function codeFor(email: string): string {
  const code = mailServer.latest(email)?.text.match(/^\d{6}$/m)?.[0];
  if (!code) throw new Error(`没有收到发给 ${email} 的验证码`);
  return code;
}

/** 从最近一封邮件里取设置密码链接的令牌 */
export function tokenFor(email: string): string {
  const token = mailServer.latest(email)?.text.match(/#token=([\w-]+)/)?.[1];
  if (!token) throw new Error(`没有收到发给 ${email} 的链接`);
  return token;
}

export const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");

/** 期望得到可以给用户看的错误，且提示里含有指定文字 */
export async function expectAppError(action: Promise<unknown>, kind: string, text = "") {
  await expect(action).rejects.toMatchObject({
    name: "AppError",
    kind,
    message: expect.stringContaining(text),
  });
}
