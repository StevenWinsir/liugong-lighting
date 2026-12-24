import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mailLimits } from "@/config/limits";
import { getLogger } from "@/server/logger";
import { createMailer } from "@/server/mail/mailer";
import { mailTemplates, renderMail } from "@/server/mail/templates";
import { TestMailServer } from "../support/mail-server";

const from = "no-reply@mail.example.com";
const to = "a@example.com";

describe("邮件模板", () => {
  it("验证码邮件写明用途和有效期，文字版与网页版内容一致", () => {
    const mail = renderMail(mailTemplates.loginCode("123456"));
    expect(mail.subject).toBe("刘工照明工作室登录验证码");
    for (const body of [mail.text, mail.html]) {
      expect(body).toContain("123456");
      expect(body).toContain("10 分钟内有效");
    }
  });

  it("姓名里的特殊字符会转义，不能插入网页内容", () => {
    const { html } = renderMail(mailTemplates.staffPassword('<img src="x">', "https://a.com/#t=1"));
    expect(html).not.toContain("<img");
  });
});

/** R3-T14：主邮件服务停用后自动改用备用服务并告警。 */
describe("主备邮件服务切换", () => {
  const primary = new TestMailServer();
  const backup = new TestMailServer();
  let urls: { primaryUrl: string; backupUrl: string };

  beforeEach(async () => {
    vi.stubEnv("LOG_LEVEL", "fatal");
    primary.received.length = 0;
    backup.received.length = 0;
    primary.rejecting = false;
    backup.rejecting = false;
    urls = {
      primaryUrl: `smtp://127.0.0.1:${await primary.start(0)}`,
      backupUrl: `smtp://127.0.0.1:${await backup.start(0)}`,
    };
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await Promise.all([primary.stop(), backup.stop()]);
  });

  it("平时只用主服务，邮件内容完整", async () => {
    await createMailer({ ...urls, from })(to, mailTemplates.loginCode("123456"));
    expect(backup.received).toEqual([]);
    expect(primary.latest(to)).toMatchObject({ subject: "刘工照明工作室登录验证码" });
    expect(primary.latest(to)?.text).toContain("123456");
    expect(primary.latest(to)?.from).toContain(from);
  });

  it("主服务连不上时，同一封邮件立即由备用服务送出，并记录告警", async () => {
    await primary.stop();
    const error = vi.spyOn(getLogger(), "error");
    await createMailer({ ...urls, from })(to, mailTemplates.loginCode("123456"));
    expect(backup.received).toHaveLength(1);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ alert: "mail_primary_failed" }),
      expect.any(String),
    );
  });

  it("连续失败后暂停使用主服务，冷却结束再恢复", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    primary.rejecting = true;
    const error = vi.spyOn(getLogger(), "error");
    const send = createMailer({ ...urls, from });
    const { primaryMaxFailures } = mailLimits;
    for (let i = 0; i < primaryMaxFailures + 2; i++) await send(to, mailTemplates.loginCode("1"));
    // 冷却期间不再尝试主服务，因此告警次数停在上限
    expect(error).toHaveBeenCalledTimes(primaryMaxFailures);
    expect(backup.received).toHaveLength(primaryMaxFailures + 2);

    primary.rejecting = false;
    vi.setSystemTime(Date.now() + mailLimits.primaryCooldownMs);
    await send(to, mailTemplates.loginCode("2"));
    expect(primary.received).toHaveLength(1);
  });

  it("两个服务都失败，或没有备用服务时，如实报错", async () => {
    primary.rejecting = true;
    backup.rejecting = true;
    await expect(createMailer({ ...urls, from })(to, mailTemplates.emailChanged())).rejects.toThrow();
    const { primaryUrl } = urls;
    await expect(
      createMailer({ primaryUrl, from })(to, mailTemplates.emailChanged()),
    ).rejects.toThrow();
  });
});
