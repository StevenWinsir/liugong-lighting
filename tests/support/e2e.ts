import AxeBuilder from "@axe-core/playwright";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import { expect, test as base, type Browser, type Page } from "@playwright/test";
import { testEnv, testHelperPort } from "./env";
import { TEST_PASSWORD } from "./credentials";

export const helper = `http://127.0.0.1:${testHelperPort}`;
export { expect };
export const unique = () => Math.random().toString(36).slice(2, 10);
export const newEmail = (name: string) => `${name}-${unique()}@example.com`;
export const randomIp = () =>
  `198.18.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;

/** 每个用例使用不同的来源 IP，互不占用发送次数。真实环境中该请求头由 Nginx 覆盖。 */
export const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => provide({ "x-real-ip": randomIp() }),
  /** 每个用例都顺带检查：页面上没有内容被安全策略拦截（handoff 16.1） */
  page: async ({ page }, provide) => {
    const blocked: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) blocked.push(message.text());
    });
    await provide(page);
    expect(blocked, "被内容安全策略拦截").toEqual([]);
  },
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

/** 等到这个邮箱收到符合 match 的邮件，返回最近一封 */
export async function mailFor(email: string, match = ""): Promise<{ subject: string; text: string }> {
  const query = new URLSearchParams({ to: email, match });
  let mail: { subject: string; text: string } | null = null;
  await expect
    .poll(async () => {
      mail = await (await fetch(`${helper}/mail?${query}`)).json();
      return mail;
    })
    .not.toBeNull();
  return mail!;
}
export const codeFor = async (email: string) =>
  (await mailFor(email, "^\\d{6}$")).text.match(/^\d{6}$/m)![0];

export async function requestCode(page: Page, email: string) {
  await page.getByLabel("邮箱").fill(email);
  // 登录页要主动勾选同意协议（R5），默认不勾
  await page.getByRole("checkbox", { name: /同意/ }).check();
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
  // 站内换页时，框架先移除旧标题再放上新标题，中间有几毫秒没有标题；一直没有标题的页面仍会在这里失败
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
}

/** 让辅助服务改动作品和服务内容，见 e2e-helper 的 contentActions */
export async function changeContent(action: string, body: unknown = {}): Promise<void> {
  const response = await fetch(`${helper}/content/${action}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  expect(response.ok, `${action}：${await response.text()}`).toBe(true);
}

/** 让辅助服务把报价或项目准备到某一步，见 e2e-projects */
export async function prepareProject<S extends "quoted" | "started" | "in_review">(
  email: string,
  stage: S,
  quote: Record<string, unknown> = {},
) {
  const response = await fetch(`${helper}/content/project`, {
    method: "POST",
    body: JSON.stringify({ email, stage, quote }),
  });
  const body = await response.text();
  expect(response.ok, body).toBe(true);
  return JSON.parse(body) as Record<
    | "inquiryId"
    | "quoteId"
    | "quoteNumber"
    | "title"
    | "designer"
    | (S extends "quoted" ? never : "projectId")
    | (S extends "in_review" ? "deliverableId" | "previewId" | "finalId" | "versionId" : never),
    string
  >;
}

/** 官网图片所在的公开桶。首页除了它不能请求任何其他域名（K1） */
export const imageOrigin = testEnv.COS_PUBLIC_DOMAIN;

/** 滚动到底，触发延迟加载的图片。 */
export async function loadWholePage(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState("networkidle");
}

/** 另一个人的浏览器 */
export async function another(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-real-ip": randomIp() },
    viewport: { width: 1280, height: 800 },
  });
  return context.newPage();
}

/** 选一个下拉项 */
export async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
const next = (page: Page) => page.getByRole("button", { name: "下一步" }).click();

/** 官网提交需求的三步，停在提交之前 */
export async function fillInquiry(page: Page, email: string, { city = "杭州", contact = "王工" } = {}) {
  await choose(page, "建筑类型", "酒店");
  await page.getByLabel("所在城市").fill(city);
  await next(page);
  await page.getByRole("checkbox", { name: "灯光方案与效果图" }).check();
  await next(page);
  await page.getByLabel("联系人").fill(contact);
  await page.getByLabel("手机号").fill("13800138000");
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("checkbox", { name: /同意/ }).check();
}

/** 填写并提交一条需求，返回询单编号 */
export async function submitInquiryForm(page: Page, email: string, options?: { city?: string; contact?: string }) {
  await page.goto("/inquiry");
  const openedAt = Date.now();
  await fillInquiry(page, email, options);
  // 打开后几秒内就提交会被当成程序
  await page.waitForTimeout(Math.max(0, 3_200 - (Date.now() - openedAt)));
  await page.getByRole("button", { name: "提交需求" }).click();
  await expect(page).toHaveURL("/inquiry/success");
  return (await page.getByText(/^XD\d{11,}$/).innerText()).trim();
}
