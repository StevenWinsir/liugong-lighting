import AxeBuilder from "@axe-core/playwright";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import { expect, test as base, type Page } from "@playwright/test";
import { testHelperPort } from "./env";
import { TEST_PASSWORD } from "./credentials";

export const helper = `http://127.0.0.1:${testHelperPort}`;
export const unique = () => Math.random().toString(36).slice(2, 10);
export const newEmail = (name: string) => `${name}-${unique()}@example.com`;
export const randomIp = () =>
  `198.18.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;

/** 每个用例使用不同的来源 IP，互不占用发送次数。真实环境中该请求头由 Nginx 覆盖。 */
export const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => provide({ "x-real-ip": randomIp() }),
});

type Role = "customer" | "designer" | "admin";
export async function createUser(role: Role, name = "测试成员") {
  const email = newEmail(role);
  const response = await fetch(`${helper}/users`, {
    method: "POST",
    body: JSON.stringify({ email, role, name }),
  });
  expect(response.ok).toBe(true);
  return email;
}

export async function mailFor(email: string): Promise<{ subject: string; text: string }> {
  let mail: { subject: string; text: string } | null = null;
  await expect
    .poll(async () => {
      mail = await (await fetch(`${helper}/mail?to=${encodeURIComponent(email)}`)).json();
      return mail;
    })
    .not.toBeNull();
  return mail!;
}
export const codeFor = async (email: string) => (await mailFor(email)).text.match(/^\d{6}$/m)![0];

export async function requestCode(page: Page, email: string) {
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "获取验证码" }).click();
  await expect(page.getByText(`验证码已发送到 ${email}`)).toBeVisible();
}

export async function customerLogin(page: Page, email: string, path = "/login") {
  await page.goto(path);
  await requestCode(page, email);
  await page.getByLabel("验证码").fill(await codeFor(email));
  await page.getByRole("button", { name: "登录" }).click();
}

export async function staffPassword(page: Page, email: string, path = "/staff/login") {
  await page.goto(path);
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();
}

export const totp = (secret: string) =>
  createOTP(new TextDecoder().decode(base32.decode(secret)), { digits: 6, period: 30 }).totp();

/** 新管理员首次登录并开启两步验证，返回密钥和备用码 */
export async function adminLogin(page: Page, email: string) {
  await staffPassword(page, email);
  await expect(page).toHaveURL("/staff/two-factor");
  await page.getByLabel("当前密码").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "开始设置" }).click();
  const secret = await page.locator("code").first().innerText();
  const backupCodes = await page.getByRole("list", { name: "备用码" }).getByRole("listitem").allInnerTexts();
  await page.getByLabel("动态验证码").fill(await totp(secret));
  await page.getByRole("button", { name: "完成开启" }).click();
  await expect(page.getByRole("heading", { name: "工作台" })).toBeVisible();
  return { secret, backupCodes };
}

export async function expectAccessible(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "页面不应出现横向滚动").toBe(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
}
