import { photo } from "../support/samples";
import {
  adminLogin,
  choose,
  createUser,
  customerLogin,
  expect,
  expectAccessible,
  helper,
  mailFor,
  newEmail,
  randomIp,
  staffPassword,
  submitInquiryForm,
  test,
  unique,
} from "../support/e2e";
import type { Browser, Page } from "@playwright/test";

/** 另一个人的浏览器 */
async function another(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-real-ip": randomIp() },
    viewport: { width: 1280, height: 800 },
  });
  return context.newPage();
}
const openInquiry = async (page: Page, number: string) => {
  await page.goto(`/admin/inquiries?q=${number}`);
  await page.getByRole("link", { name: number }).click();
  await expect(page.getByRole("heading", { level: 1, name: number })).toBeVisible();
};

test("E3 询单从提交到关闭：客服分派、请客户补资料、客户登录补充、跟进、发作品说明、关闭", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const email = newEmail("loop");
  const contact = `闭环${unique()}`;
  const number = await submitInquiryForm(page, email, { contact, city: "苏州" });
  const permitUrl = page.url();

  const designerName = `设计师${unique()}`;
  await createUser("designer", designerName);
  const admin = await another(browser);
  await adminLogin(admin, await createUser("admin", "负责人"));
  await expect(admin.getByRole("region", { name: "待处理的新询单", exact: true }).first()).toBeVisible();
  // R6-T2：企业微信群和后台都收到，群里不出现联系方式
  await expect
    .poll(async () => JSON.stringify(await (await fetch(`${helper}/wecom`)).json()), { timeout: 60_000 })
    .toContain(number);
  const group = JSON.stringify(await (await fetch(`${helper}/wecom`)).json());
  expect(group).not.toContain(email);
  expect(group).not.toContain("13800138000");

  await openInquiry(admin, number);
  await expectAccessible(admin);
  await admin.getByRole("button", { name: "开始评估" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "开始评估" }).click();
  await expect(admin.getByText("请选择负责人")).toBeVisible();
  await choose(admin, "负责人", designerName);
  await admin.getByRole("dialog").getByRole("button", { name: "开始评估" }).click();
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await expect(admin.getByRole("main")).toContainText(designerName);

  await admin.getByRole("button", { name: "请客户补充资料" }).click();
  await admin.getByLabel("需要客户补充什么").fill("请提供南立面图");
  await admin.getByRole("dialog").getByRole("button", { name: "请客户补充资料" }).click();
  await expect(admin.getByText("正在等客户补充")).toBeVisible();

  // R6-T6：用提交时的邮箱登录，看到之前的询单并补充
  await expect(async () => {
    expect((await mailFor(email)).subject + (await mailFor(email)).text).toContain("补充");
  }).toPass({ timeout: 30_000 });
  expect(permitUrl).toContain("/inquiry/success");
  await customerLogin(page, email);
  await expect(page).toHaveURL("/portal");
  await expect(page.getByRole("heading", { name: "需要您补充资料" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: new RegExp(number) }).click();
  await expect(page.getByText("请提供南立面图")).toBeVisible();
  await page.getByRole("button", { name: "提交补充资料" }).click();
  await expect(page.getByText("请先上传资料，或写一句说明")).toBeVisible();
  await choose(page, "这批文件是", "建筑图纸");
  await page
    .getByLabel("选择要上传的文件")
    .setInputFiles({ name: "南立面.jpg", mimeType: "image/jpeg", buffer: await photo() });
  await expect(page.getByRole("list", { name: "附件" })).toContainText("南立面.jpg", { timeout: 30_000 });
  await expectAccessible(page);
  await page.getByLabel("补充说明").fill("南立面图已上传");
  await page.getByRole("button", { name: "提交补充资料" }).click();
  await expect(page.getByText("我们正在看资料")).toBeVisible();

  await admin.reload();
  await expect(admin.getByRole("list", { name: "附件" })).toContainText("南立面.jpg");
  await expect(admin.getByText(/客户补充：南立面图已上传/)).toBeVisible();
  await choose(admin, "跟进方式", "电话");
  await admin.getByLabel("跟进内容").fill("客户希望突出屋顶");
  await admin.getByLabel("下次跟进").fill("2026-01-05");
  await admin.getByRole("button", { name: "保存跟进记录" }).click();
  await expect(admin.getByRole("list", { name: "跟进记录" })).toContainText("客户希望突出屋顶");
  await expect(admin.getByLabel("跟进内容")).toHaveValue("");

  // R6-T14
  await admin.getByRole("button", { name: "发送作品说明" }).click();
  await expect(admin.getByRole("region", { name: "作品说明全文" })).toBeVisible();
  await admin.getByRole("button", { name: "发送邮件" }).click();
  await expect(admin.getByRole("list", { name: "跟进记录" })).toContainText("发送作品说明");
  await expect(async () => {
    expect((await mailFor(email)).subject).toContain("作品");
  }).toPass({ timeout: 30_000 });

  await admin.getByRole("button", { name: "关闭询单" }).click();
  await choose(admin, "原因", "价格没谈拢");
  await admin.getByRole("dialog").getByRole("button", { name: "关闭询单" }).click();
  await expect(admin.getByText("已关闭的原因")).toBeVisible();
  // 客户看不到内部信息
  await page.reload();
  await expect(page.getByText("这条需求已关闭")).toBeVisible();
  const visible = await page.getByRole("main").innerText();
  for (const secret of ["价格没谈拢", "客户希望突出屋顶", designerName]) expect(visible).not.toContain(secret);
  await expect(page.getByRole("button", { name: "提交补充资料" })).toHaveCount(0);
});

test("R6-T8 两个人同时改同一条询单，后保存的看到冲突提示，内容还在", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const number = await submitInquiryForm(page, newEmail("conflict"), { contact: "冲突" });
  const [first, second] = [await another(browser), await another(browser)];
  await adminLogin(first, await createUser("admin", "甲"));
  await adminLogin(second, await createUser("admin", "乙"));
  for (const admin of [first, second]) {
    await openInquiry(admin, number);
    await admin.getByRole("link", { name: "修改资料" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: "修改资料" })).toBeVisible();
  }
  await expectAccessible(first);
  await first.getByLabel("项目名称").fill("甲改的名称");
  await first.getByRole("button", { name: "保存修改" }).click();
  await expect(first.getByRole("heading", { level: 1, name: number })).toBeVisible();
  await expect(first.getByText("甲改的名称")).toBeVisible();

  await second.getByLabel("项目名称").fill("乙改的名称");
  await second.getByRole("button", { name: "保存修改" }).click();
  await expect(second.getByText("这条询单刚被其他人改过")).toBeVisible();
  await expect(second.getByLabel("项目名称")).toHaveValue("乙改的名称");
  await openInquiry(second, number);
  await expect(second.getByRole("region", { name: "项目情况" })).toContainText("甲改的名称");
});

test("E7 设计师看不到别人负责的询单的联系方式；客户打不开别人的需求和附件", async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const email = newEmail("owner");
  const number = await submitInquiryForm(page, email, { contact: "归属" });
  const designer = await another(browser);
  await staffPassword(designer, await createUser("designer"));
  await expect(designer.getByRole("heading", { name: "工作台" })).toBeVisible();
  await openInquiry(designer, number);
  await expect(designer.getByText("电话和邮箱只有负责人和管理员能看到")).toBeVisible();
  const html = await designer.content();
  expect(html).not.toContain(email);
  expect(html).not.toContain("13800138000");
  await expect(designer.getByRole("link", { name: "修改资料" })).toHaveCount(0);
  for (const path of ["/admin/customers", "/admin/inquiries/new", `${new URL(designer.url()).pathname}/edit`]) {
    await designer.goto(path);
    await expect(designer.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
  }
  // 用电话搜索，搜不到自己无权查看联系方式的询单
  await designer.goto(`/admin/inquiries?q=${email}`);
  await expect(designer.getByText("没有符合条件的询单")).toBeVisible();

  await customerLogin(page, email);
  await page.getByRole("link", { name: new RegExp(number) }).click();
  await expect(page.getByRole("heading", { level: 1, name: number })).toBeVisible();
  const mine = new URL(page.url()).pathname;
  const stranger = await another(browser);
  await customerLogin(stranger, newEmail("stranger"));
  await expect(stranger).toHaveURL("/portal");
  await expect(stranger.getByText("还没有需求记录")).toBeVisible();
  await stranger.goto(mine);
  await expect(stranger.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
  await stranger.goto(mine.replace("/portal", "/admin"));
  await expect(stranger.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
});

test("代客户录入，客户登录后能看到；客户档案、历史询单和筛选（R6-06、R6-07）", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const email = newEmail("phone");
  const contact = `来电${unique()}`;
  const admin = await another(browser);
  await adminLogin(admin, await createUser("admin", "客服"));
  await admin.goto("/admin/inquiries");
  await admin.getByRole("link", { name: "代客户录入" }).click();
  await admin.getByRole("button", { name: "保存询单" }).click();
  await expect(admin.getByText("请填写联系人")).toBeVisible();
  await expectAccessible(admin);
  await admin.getByLabel("联系人").fill(contact);
  await admin.getByLabel("手机号").fill("13900139000");
  await admin.getByLabel("邮箱").fill(email);
  await choose(admin, "建筑类型", "桥梁");
  await admin.getByLabel("所在城市").fill("无锡");
  await admin.getByRole("checkbox", { name: "施工图深化" }).check();
  await admin.getByRole("button", { name: "保存询单" }).click();
  await expect(admin.getByText("由客服录入")).toBeVisible();

  await customerLogin(page, email);
  await expect(page.getByRole("heading", { name: "最近的需求" })).toBeVisible();

  await admin.goto(`/admin/customers?q=${email}`);
  await admin.getByRole("link", { name: email }).click();
  await expect(admin.getByRole("region", { name: "历史询单" }).first()).toContainText(contact);
  await admin.getByLabel("单位名称").fill("无锡某某公司");
  await admin.getByLabel("内部备注").fill("老客户介绍");
  await choose(admin, "来源", "熟人介绍");
  await admin.getByRole("button", { name: "保存档案" }).click();
  await expect(admin.getByText("档案已保存")).toBeVisible();
  await expectAccessible(admin);
  await page.goto("/portal/account");
  await expect(page.getByLabel("单位名称")).toHaveValue("无锡某某公司");
  expect(await page.content()).not.toContain("老客户介绍");

  await admin.goto("/admin/inquiries");
  await admin.getByRole("searchbox", { name: "搜索" }).fill(contact);
  await choose(admin, "所需服务", "施工图深化");
  await admin.getByRole("button", { name: "筛选" }).click();
  await expect(admin.getByRole("region", { name: "询单列表" }).getByRole("row")).toHaveCount(2);
  await expectAccessible(admin);
  await choose(admin, "所需服务", "三维建模");
  await admin.getByRole("button", { name: "筛选" }).click();
  await expect(admin.getByText("没有符合条件的询单")).toBeVisible();
  await admin.getByRole("link", { name: "清除条件" }).click();
  await expect(admin.getByRole("searchbox", { name: "搜索" })).toHaveValue("");
});
