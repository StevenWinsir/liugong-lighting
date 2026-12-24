import AxeBuilder from "@axe-core/playwright";
import { createOTP } from "@better-auth/utils/otp";
import { base32 } from "@better-auth/utils/base32";
import { expect, test as base, type Page } from "@playwright/test";
import { testHelperPort } from "../support/env";
import { TEST_PASSWORD } from "../support/credentials";

const helper = `http://127.0.0.1:${testHelperPort}`;
const unique = () => Math.random().toString(36).slice(2, 10);
const newEmail = (name: string) => `${name}-${unique()}@example.com`;
const randomIp = () =>
  `198.18.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;

/** 每个用例使用不同的来源 IP，互不占用发送次数。真实环境中该请求头由 Nginx 覆盖。 */
const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => provide({ "x-real-ip": randomIp() }),
});

type Role = "customer" | "designer" | "admin";
async function createUser(role: Role, name = "测试成员") {
  const email = newEmail(role);
  const response = await fetch(`${helper}/users`, {
    method: "POST",
    body: JSON.stringify({ email, role, name }),
  });
  expect(response.ok).toBe(true);
  return email;
}

async function mailFor(email: string): Promise<{ subject: string; text: string }> {
  let mail: { subject: string; text: string } | null = null;
  await expect
    .poll(async () => {
      mail = await (await fetch(`${helper}/mail?to=${encodeURIComponent(email)}`)).json();
      return mail;
    })
    .not.toBeNull();
  return mail!;
}
const codeFor = async (email: string) => (await mailFor(email)).text.match(/^\d{6}$/m)![0];

async function requestCode(page: Page, email: string) {
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "获取验证码" }).click();
  await expect(page.getByText(`验证码已发送到 ${email}`)).toBeVisible();
}

async function customerLogin(page: Page, email: string, path = "/login") {
  await page.goto(path);
  await requestCode(page, email);
  await page.getByLabel("验证码").fill(await codeFor(email));
  await page.getByRole("button", { name: "登录" }).click();
}

async function staffPassword(page: Page, email: string, path = "/staff/login") {
  await page.goto(path);
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();
}

const totp = (secret: string) =>
  createOTP(new TextDecoder().decode(base32.decode(secret)), { digits: 6, period: 30 }).totp();

/** 新管理员首次登录并开启两步验证，返回密钥和备用码 */
async function adminLogin(page: Page, email: string) {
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

async function expectAccessible(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "页面不应出现横向滚动").toBe(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
}

test.describe("客户登录（E2）", () => {
  test("未登录访问门户会先登录，登录后回到原页面；退出后不能再进入", async ({ page }) => {
    const email = newEmail("new");
    await page.goto("/portal/account");
    await expect(page).toHaveURL("/login?next=%2Fportal%2Faccount");
    await requestCode(page, email);
    await expect(page.getByText("没收到请查看垃圾箱")).toContainText("no-reply@mail.example.com");
    await page.getByLabel("验证码").fill(await codeFor(email));
    await page.getByLabel("验证码").press("Enter");
    await expect(page.getByRole("heading", { name: "账户" })).toBeVisible();
    await expect(page).toHaveURL("/portal/account");
    await expect(page.getByText(email).last()).toBeVisible();

    await page.goto("/");
    const menu = page.getByRole("button", { name: "打开菜单" });
    if (await menu.isVisible()) await menu.click();
    await expect(page.getByRole("link", { name: "我的门户" })).toBeVisible();

    await page.goto("/portal");
    await page.getByRole("button", { name: "退出" }).click();
    await expect(page).toHaveURL("/");
    await page.goto("/portal");
    await expect(page).toHaveURL(/\/login\?next=/);
  });

  test("会话失效后，页面和操作都要求重新登录", async ({ page, context }) => {
    await customerLogin(page, newEmail("expired"), "/login?next=/portal/account");
    await expect(page.getByRole("heading", { name: "账户" })).toBeVisible();
    // 改成一个服务器上不存在的会话：Cookie 还在，Proxy 会放行，由页面和操作拦截
    const cookie = (await context.cookies()).find(({ name }) => name.endsWith("session_token"))!;
    await context.addCookies([{ ...cookie, value: "expired.signature" }]);
    await page.getByRole("button", { name: "保存" }).click();
    await expect(page).toHaveURL("/login?next=%2Fportal%2Faccount");
    await page.goto("/portal");
    await expect(page).toHaveURL("/login?next=%2Fportal");
  });

  test("输入有误时用中文说明，焦点移到出错项；连续输错 3 次须重新获取", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "获取验证码" }).click();
    await expect(page.getByText("请填写邮箱")).toBeVisible();
    await expect(page.getByLabel("邮箱")).toBeFocused();

    const email = newEmail("wrong");
    await requestCode(page, email);
    const code = await codeFor(email);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) {
      await page.getByLabel("验证码").fill(wrong);
      await page.getByRole("button", { name: "登录" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "验证码不正确" })).toBeVisible();
      await expect(page.getByRole("button", { name: "登录" })).toBeEnabled();
    }
    await page.getByLabel("验证码").fill(code);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "请重新获取" })).toBeVisible();
    await expect(page.getByRole("button", { name: /秒后可重新获取/ })).toBeDisabled();

    // 换回邮箱输入再次获取，仍受 60 秒限制
    await page.getByRole("button", { name: "换一个邮箱" }).click();
    await page.getByLabel("邮箱").fill(email.toUpperCase());
    await page.getByRole("button", { name: "获取验证码" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "秒后再获取" })).toBeVisible();
  });

  for (const next of ["https://evil.example/", "//evil.example", "/\\evil.example", "/admin"]) {
    test(`R3-T10 返回地址为 ${next} 时进入站内默认页`, async ({ page }) => {
      await customerLogin(page, newEmail("next"), `/login?next=${encodeURIComponent(next)}`);
      await expect(page).toHaveURL("/portal");
    });
  }

  test("修改资料后保存成功，刷新后仍在", async ({ page }) => {
    await customerLogin(page, newEmail("profile"), "/login?next=/portal/account");
    await page.getByLabel("联系电话").fill("微信同号");
    await page.getByRole("button", { name: "保存" }).click();
    await expect(page.getByText("请输入正确的电话")).toBeVisible();
    await page.getByLabel("联系电话").fill("13800138000");
    await page.getByLabel("联系人").fill("张三");
    await page.getByRole("combobox", { name: "客户类型" }).click();
    await page.getByRole("option", { name: "设计单位" }).click();
    await page.getByRole("button", { name: "保存" }).click();
    await expect(page.getByText("资料已保存")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("联系人")).toHaveValue("张三");
    await expect(page.getByRole("combobox", { name: "客户类型" })).toContainText("设计单位");
  });

  test("更换登录邮箱后，用新邮箱登录进入同一账号", async ({ page }) => {
    const email = newEmail("before");
    const changed = newEmail("after");
    await customerLogin(page, email, "/login?next=/portal/account");
    await page.getByLabel("新邮箱").fill(changed);
    await page.getByRole("button", { name: "获取验证码" }).click();
    await expect(page.getByText(`验证码已发送到 ${changed}`)).toBeVisible();
    await page.getByLabel("验证码").fill(await codeFor(changed));
    await page.getByRole("button", { name: "确认更换" }).click();
    await expect(page.getByText("登录邮箱已更换")).toBeVisible();
    await expect(page.getByText(changed).last()).toBeVisible();
    expect((await mailFor(email)).subject).toContain("登录邮箱已更换");
  });
});

test.describe("员工登录与权限", () => {
  test("R3-T5 管理员首次登录必须先开启两步验证，再次登录要输入动态验证码", async ({ page }) => {
    const email = await createUser("admin", "负责人");
    await staffPassword(page, email);
    await expect(page).toHaveURL("/staff/two-factor");
    for (const path of ["/admin", "/admin/members"]) {
      await page.goto(path);
      await expect(page).toHaveURL("/staff/two-factor");
      await expect(page.getByRole("heading", { name: "开启两步验证" })).toBeVisible();
    }
    await page.context().clearCookies();
    const { secret, backupCodes } = await adminLogin(page, email);
    expect(backupCodes).toHaveLength(10);

    await page.getByRole("button", { name: "退出" }).click();
    await expect(page).toHaveURL("/staff/login");
    await staffPassword(page, email, "/staff/login?next=/admin/members");
    await expect(page.getByLabel("动态验证码")).toBeVisible();
    await page.getByLabel("动态验证码").fill(await totp(secret));
    await page.getByRole("button", { name: "确认登录" }).click();
    await expect(page).toHaveURL("/admin/members");

    await page.getByRole("button", { name: "退出" }).click();
    await staffPassword(page, email);
    await page.getByRole("button", { name: /用备用码/ }).click();
    await page.getByLabel("备用码").fill(backupCodes[0]!);
    await page.getByRole("button", { name: "确认登录" }).click();
    await expect(page.getByRole("heading", { name: "工作台" })).toBeVisible();
  });

  test("R3-T7 客户不能访问后台，设计师不能访问成员管理，也看不到内容", async ({
    page,
    browser,
  }) => {
    await customerLogin(page, newEmail("curious"));
    await expect(page).toHaveURL("/portal");
    for (const path of ["/admin", "/admin/members", "/admin/audit"]) {
      const response = await page.goto(path);
      await expect(page.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
      const html = await response!.text();
      for (const secret of ["工作台", "新增成员", "后台导航"]) expect(html).not.toContain(secret);
    }

    const other = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
    const designer = await other.newPage();
    await staffPassword(designer, await createUser("designer"));
    await expect(designer.getByRole("heading", { name: "工作台" })).toBeVisible();
    await expect(designer.getByRole("link", { name: "成员" })).toHaveCount(0);
    for (const path of ["/admin/members", "/admin/audit", "/admin/payments"]) {
      const response = await designer.goto(path);
      await expect(designer.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
      expect(await response!.text()).not.toContain("新增成员");
    }
    await designer.goto("/admin/inquiries");
    await expect(designer.getByText("这个栏目还在建设中")).toBeVisible();
    await other.close();
  });

  test("R3-T6 新增设计师、设置密码、停用后其下一次操作即退出", async ({ page, browser }) => {
    await adminLogin(page, await createUser("admin", "负责人"));
    await page.goto("/admin/members");
    const email = newEmail("wang");
    const name = `王工${unique()}`;
    await page.getByRole("button", { name: "新增成员" }).click();
    await page.getByLabel("姓名").fill(name);
    await page.getByRole("textbox", { name: "邮箱" }).fill(email);
    await page.getByRole("button", { name: "添加并发送链接" }).click();
    await expect(page.getByText("成员已添加")).toBeVisible();
    await page.getByRole("button", { name: "关闭" }).click();
    const row = page.getByRole("row", { name: new RegExp(name) });
    await expect(row).toContainText("等待设置密码");

    const other = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
    const designer = await other.newPage();
    const link = (await mailFor(email)).text.match(/https?:\/\/\S+/)![0];
    await designer.goto(link);
    await designer.getByLabel("新密码").fill(TEST_PASSWORD);
    await designer.getByLabel("再输入一次").fill(TEST_PASSWORD);
    await designer.getByRole("button", { name: "保存密码" }).click();
    await designer.getByRole("link", { name: "去登录" }).click();
    await designer.getByLabel("邮箱").fill(email);
    await designer.getByLabel("密码").fill(TEST_PASSWORD);
    await designer.getByRole("button", { name: "登录" }).click();
    await expect(designer.getByRole("heading", { name: "工作台" })).toBeVisible();

    await row.getByRole("button", { name: /^停用/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "停用成员" }).click();
    await expect(row).toContainText("已停用");

    await designer.goto("/admin/inquiries");
    await expect(designer).toHaveURL("/staff/login?next=%2Fadmin%2Finquiries");
    await other.close();
  });

  test("R3-T16 员工邮箱从客户入口得不到验证码，页面提示与普通邮箱相同", async ({ page }) => {
    const email = await createUser("designer");
    await page.goto("/login");
    await requestCode(page, email);
    expect((await mailFor(email)).text).toContain("员工登录页");
    await page.getByLabel("验证码").fill("123456");
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "验证码不正确" })).toBeVisible();
    await page.goto("/admin");
    await expect(page).toHaveURL("/staff/login?next=%2Fadmin");
  });

  test("R3-T8 设计师重放管理员的操作请求被拒绝", async ({ page, browser }) => {
    await adminLogin(page, await createUser("admin", "负责人"));
    await page.goto("/admin/members");
    const captured = page.waitForRequest((request) => request.method() === "POST");
    const email = newEmail("replayed");
    await page.getByRole("button", { name: "新增成员" }).click();
    await page.getByLabel("姓名").fill("重放");
    await page.getByRole("textbox", { name: "邮箱" }).fill(newEmail("original"));
    await page.getByRole("button", { name: "添加并发送链接" }).click();
    const original = await captured;
    await expect(page.getByText("成员已添加")).toBeVisible();

    const other = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
    const designer = await other.newPage();
    await staffPassword(designer, await createUser("designer"));
    await expect(designer.getByRole("heading", { name: "工作台" })).toBeVisible();
    const headers = original.headers();
    const response = await other.request.post("/admin", {
      headers: {
        "next-action": headers["next-action"]!,
        "content-type": headers["content-type"]!,
        origin: "http://127.0.0.1:52888",
      },
      data: JSON.stringify([{ name: "越权", email, role: "admin" }]),
    });
    const body = await response.text();
    expect(body).toContain("没有找到对应的内容");
    expect(body).not.toContain("mailSent");
    expect(await (await fetch(`${helper}/mail?to=${email}`)).json()).toBeNull();
    await other.close();
  });
});

test("登录、账户、成员页面通过无障碍检查、不横向滚动，且不出现手机号登录", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "获取验证码" })).toBeEnabled();
  await expect(page.getByText(/手机号/)).toHaveCount(0);
  await expectAccessible(page);
  await customerLogin(page, newEmail("axe"), "/login?next=/portal/account");
  await expect(page.getByRole("heading", { name: "联系资料" })).toBeVisible();
  await expectAccessible(page);
  await page.context().clearCookies();

  await page.goto("/staff/login");
  await expect(page.getByRole("button", { name: "登录" })).toBeEnabled();
  await expectAccessible(page);
  await page.goto("/staff/set-password#token=x");
  await expectAccessible(page);

  const email = await createUser("admin", "负责人");
  await staffPassword(page, email);
  await page.getByLabel("当前密码").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "开始设置" }).click();
  await expect(page.getByRole("img", { name: "两步验证二维码" })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("动态验证码").fill(await totp(await page.locator("code").first().innerText()));
  await page.getByRole("button", { name: "完成开启" }).click();
  await expect(page.getByRole("heading", { name: "工作台" })).toBeVisible();
  await page.goto("/admin/members");
  await expect(page.getByRole("heading", { name: "成员" })).toBeVisible();
  await expectAccessible(page);
});
