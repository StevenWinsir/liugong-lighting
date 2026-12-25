import {
  adminLogin,
  createUser,
  customerLogin,
  expect,
  expectAccessible,
  newEmail,
  prepareProject,
  test,
} from "../support/e2e";
import { unzip } from "../support/xlsx";

test("客户下载个人信息副本后注销账号，旧登录立即失效", async ({ page }) => {
  const email = newEmail("forget");
  await customerLogin(page, email, "/login?next=%2Fportal%2Faccount");
  await page.getByLabel("联系人").fill("欧阳明月");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("资料已保存")).toBeVisible();
  await page.getByRole("link", { name: "管理个人信息" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "个人信息" })).toBeVisible();
  await expectAccessible(page);

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "下载我的个人信息" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^个人信息-\d{8}\.xlsx$/);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  const sheet = unzip(Buffer.concat(chunks))["xl/worksheets/sheet1.xml"]!;
  expect(sheet).toContain(email);
  expect(sheet).toContain("欧阳明月");

  await page.getByLabel("输入登录邮箱以确认").fill("wrong@example.com");
  await page.getByRole("button", { name: "注销账号" }).click();
  await expect(page.getByText("和登录邮箱不一致")).toBeVisible();
  await page.getByLabel("输入登录邮箱以确认").fill(email);
  await page.getByRole("button", { name: "注销账号" }).click();
  await expect(page.getByText("账号已注销")).toBeVisible();
  await expectAccessible(page);

  await page.goto("/portal/account");
  await expect(page).toHaveURL(/\/login/);
});

test("有没结束的项目时不能注销；未登录和员工拿不到个人信息副本", async ({ page, request }) => {
  const anonymous = await request.get("/api/personal-data", { maxRedirects: 0 });
  expect(anonymous.status()).toBe(302);
  expect(anonymous.headers().location).toContain("/login");

  const email = newEmail("busy");
  await prepareProject(email, "started");
  await adminLogin(page, await createUser("admin", "负责人"));
  expect((await page.request.get("/api/personal-data", { maxRedirects: 0 })).status()).not.toBe(200);
  await page.goto(`/admin/customers?q=${encodeURIComponent(email)}`);
  await page.getByRole("link", { name: email }).click();
  await page.getByLabel("输入登录邮箱以确认").fill(email);
  await page.getByRole("button", { name: "注销账号" }).click();
  await expect(page.getByText("还有没结束的项目")).toHaveCount(2);
  await expectAccessible(page);
});
