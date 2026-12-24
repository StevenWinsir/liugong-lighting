import type { Browser, Page } from "@playwright/test";
import { workScoreItems } from "../../src/config/business";
import {
  adminLogin,
  changeContent,
  choose,
  codeFor,
  createUser,
  expect,
  expectAccessible,
  fillInquiry,
  newEmail,
  prepareProject,
  randomIp,
  test,
} from "../support/e2e";
import { photo } from "../support/samples";

/** 管理员在后台改全站内容和设置，在其他用例都结束后逐个执行，每个用例结束时改回去。 */
test.describe.configure({ mode: "serial" });

test.afterEach(async () => {
  await changeContent("restore-site");
  await changeContent("refresh", { all: true });
});

const panel = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
async function visitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
  return context.newPage();
}
async function saveSetting(admin: Page, group: string, values: Record<string, string>) {
  await admin.goto("/admin/settings");
  // 页面脚本就绪后按钮才可用。在那之前填进多行文本框的内容会被还原
  await expect(panel(admin, group).getByRole("button", { name: "保存", exact: true })).toBeEnabled();
  for (const [label, value] of Object.entries(values)) {
    await panel(admin, group).getByLabel(label).fill(value);
  }
  await panel(admin, group).getByRole("button", { name: "保存", exact: true }).click();
  await expect(panel(admin, group).getByText("已保存，立即生效")).toBeVisible();
}
/** 新增一个作品，停在编辑页 */
async function newWork(admin: Page, slug: string, type: string) {
  await admin.goto("/admin/content");
  await admin.getByRole("link", { name: "新增作品" }).click();
  await admin.getByLabel("作品名称").fill(`后台新增 ${slug}`);
  await admin.getByLabel("网址标识").fill(slug);
  await choose(admin, "作品类型", type);
  await choose(admin, "建筑类型", "酒店");
  await admin.getByLabel("一句话设计要点").fill("竖向石材洗墙，檐口线性勾勒。");
  await admin.getByLabel("设计说明").fill("业主关心夜间效果，灯光不能照进客房。");
  await admin.getByLabel("成果清单").fill("立面灯位图 4 张");
  await admin.getByRole("checkbox", { name: "精选，出现在首页" }).check();
  await admin.getByRole("button", { name: "保存，下一步上传图片" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: `后台新增 ${slug}` })).toBeVisible();
}
async function addCover(admin: Page) {
  const images = panel(admin, "图片和方案册");
  await images.getByLabel("素材来源").first().fill("本工作室制作");
  await images.getByLabel("授权情况").first().fill("自有版权");
  await images.getByLabel("选择要上传的文件").first().setInputFiles({
    name: "夜景.jpg",
    mimeType: "image/jpeg",
    buffer: await photo(2400, 1600),
  });
  const card = images.getByRole("list", { name: "作品素材" }).getByRole("listitem").first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.getByLabel("画面描述").fill("酒店夜景，竖向石材被均匀照亮");
  await choose(admin, "用在哪里", "主效果图");
  await card.getByRole("checkbox", { name: /已审核/ }).check();
  await images.getByRole("button", { name: "保存图片" }).click();
  await expect(images.getByText("图片已保存")).toBeVisible();
}
async function scoreAll(admin: Page, points: Partial<Record<string, string>> = {}) {
  for (const label of Object.values(workScoreItems)) await choose(admin, label, points[label] ?? "5 分");
  await panel(admin, "评分").getByRole("button", { name: "保存评分" }).click();
  await expect(panel(admin, "评分").getByText("评分已保存")).toBeVisible();
}

test("R6-T9 管理员新增作品、换电话、改首页文案，官网立即更新；发布前只有管理员能预览", async ({ page: admin, browser }) => {
  test.setTimeout(150_000);
  const site = await visitor(browser);
  // 先打开一次，确认之后看到的不是第一次生成的页面
  for (const path of ["/", "/works", "/about"]) await site.goto(path);
  await adminLogin(admin, await createUser("admin", "刘工"));

  const slug = "added-in-admin";
  await newWork(admin, slug, "设计作品");
  await expect(panel(admin, "发布")).toContainText("没有主效果图");
  await addCover(admin);
  await expectAccessible(admin);

  await panel(admin, "发布").getByRole("link", { name: "预览" }).click();
  await expect(admin.getByText("预览，只有工作室管理员能看到")).toBeVisible();
  await expect(admin.getByRole("heading", { name: `后台新增 ${slug}` })).toBeVisible();
  const preview = admin.url();
  await expectAccessible(admin);
  // 预览过以后，官网上仍然没有；别人拿到预览地址也打不开
  expect((await site.goto(`/works/${slug}`))?.status()).toBe(404);
  await site.goto(preview);
  await expect(site).toHaveURL(/\/staff\/login/);

  await admin.getByRole("link", { name: "返回编辑" }).click();
  await scoreAll(admin);
  await panel(admin, "发布").getByRole("button", { name: "发布到官网" }).click();
  await expect(panel(admin, "发布")).toContainText("已发布，官网上可以看到");
  expect((await site.goto(`/works/${slug}`))?.status()).toBe(200);
  await expect(site.getByRole("img", { name: "酒店夜景，竖向石材被均匀照亮" }).first()).toBeVisible();
  for (const path of ["/", "/works"]) {
    await site.goto(path);
    await expect(site.getByRole("main"), path).toContainText(`后台新增 ${slug}`);
  }

  // 纯数字的手机号也要能显示
  await saveSetting(admin, "联系方式", { 电话: "13800138000" });
  await site.goto("/about");
  await expect(site.getByRole("link", { name: /13800138000/ }).first()).toBeVisible();
  await saveSetting(admin, "首页文案", { 大标题: "让建筑在夜里被看见" });
  await site.goto("/");
  await expect(site.getByRole("heading", { level: 1, name: "让建筑在夜里被看见" })).toBeVisible();

  await admin.goto("/admin/content");
  await admin.getByRole("link", { name: `后台新增 ${slug}` }).click();
  await panel(admin, "发布").getByRole("button", { name: "从官网撤下" }).click();
  await expect(panel(admin, "发布")).toContainText("还没有发布");
  expect((await site.goto(`/works/${slug}`))?.status()).toBe(404);
});

test("R6-T10 没有授权的真实项目、低于 4 分的作品不能发布，页面说明原因", async ({ page: admin }) => {
  test.setTimeout(120_000);
  await adminLogin(admin, await createUser("admin", "刘工"));
  await newWork(admin, "blocked-work", "真实项目");
  await addCover(admin);
  await scoreAll(admin, { [workScoreItems.legal]: "3 分" });
  const publish = panel(admin, "发布");
  await publish.getByRole("button", { name: "发布到官网" }).click();
  await expect(publish.getByRole("alert").filter({ hasText: "还不能发布" }).last()).toBeVisible();
  await expect(publish).toContainText(`“${workScoreItems.legal}”只有 3 分，低于 4 分`);
  await expect(publish).toContainText("真实项目没有在有效期内的展示授权");
  await expectAccessible(admin);

  await scoreAll(admin);
  const authorization = panel(admin, "展示授权");
  await authorization.getByRole("button", { name: "添加授权" }).click();
  await authorization.getByRole("button", { name: "保存授权记录" }).click();
  await expect(authorization.getByText("请填写授权方")).toBeVisible();
  await authorization.getByLabel("授权方").fill("某酒店");
  await authorization.getByLabel("授权范围").fill("官网展示，不公开客户名称");
  await authorization.getByLabel("开始日期").fill("2025-01-01");
  await authorization.getByRole("button", { name: "保存授权记录" }).click();
  await expect(authorization.getByText("授权记录已保存")).toBeVisible();
  await publish.getByRole("button", { name: "发布到官网" }).click();
  await expect(publish).toContainText("已发布，官网上可以看到");

  // 发布后补录一次低分，自动撤下并说明
  await scoreAll(admin, { [workScoreItems.logic]: "2 分" });
  await expect(panel(admin, "评分")).toContainText("这个作品已从官网撤下");
});

test("R6-T5 打开“提交需求须先验证邮箱”立即生效，关闭后恢复", async ({ page: admin, browser }) => {
  test.setTimeout(120_000);
  await adminLogin(admin, await createUser("admin", "刘工"));
  const toggle = async (on: boolean) => {
    await admin.goto("/admin/settings");
    const features = panel(admin, "功能开关");
    await features.getByRole("switch", { name: "提交需求须先验证邮箱" }).setChecked(on);
    await features.getByRole("button", { name: "保存", exact: true }).click();
    await expect(features.getByText("已保存，立即生效")).toBeVisible();
  };
  const submit = async () => {
    const site = await visitor(browser);
    const email = newEmail("verify");
    await site.goto("/inquiry");
    await fillInquiry(site, email);
    await site.waitForTimeout(3_200);
    await site.getByRole("button", { name: "提交需求" }).click();
    return { site, email };
  };
  await toggle(true);
  const { site, email } = await submit();
  await expect(site.getByRole("heading", { name: "验证邮箱后提交" })).toBeVisible();
  await site.getByLabel("验证码").fill(await codeFor(email));
  await site.getByRole("button", { name: "验证并提交" }).click();
  await expect(site).toHaveURL("/inquiry/success");
  await expect(site.getByText(/^XD\d{11,}$/)).toBeVisible();

  await toggle(false);
  await expect((await submit()).site).toHaveURL("/inquiry/success");
});

test("服务项、常见问题保存后官网立即更新；内容和设置各页在手机上可用（R6-09、R6-10）", async ({ page: admin, browser }) => {
  test.setTimeout(120_000);
  const site = await visitor(browser);
  for (const path of ["/", "/services/modeling"]) await site.goto(path);
  await adminLogin(admin, await createUser("admin", "刘工"));

  await admin.goto("/admin/content/services");
  const service = admin.getByRole("region", { name: "服务项" }).getByRole("link").first();
  const name = (await service.innerText()).trim();
  await service.click();
  await admin.getByLabel("一句话说明").fill("在后台改过的服务说明");
  await admin.getByRole("button", { name: "预览" }).click();
  await expect(admin.getByRole("dialog", { name })).toContainText("在后台改过的服务说明");
  await expectAccessible(admin);
  await admin.keyboard.press("Escape");
  await site.goto("/services");
  await expect(site.getByRole("main")).not.toContainText("在后台改过的服务说明");
  await admin.getByRole("button", { name: "保存服务项" }).click();
  await expect(admin.getByText("已保存，官网已更新")).toBeVisible();
  await site.reload();
  await expect(site.getByRole("main")).toContainText("在后台改过的服务说明");

  await admin.goto("/admin/content/faqs");
  await admin.getByRole("button", { name: "新增问题" }).click();
  await admin.getByRole("dialog").getByLabel("问题").fill("可以只做施工图吗");
  await admin.getByRole("dialog").getByLabel("回答").fill("可以，请上传已有的方案。");
  await admin.getByRole("button", { name: "保存问题" }).click();
  const item = admin.getByRole("list", { name: "常见问题" }).getByRole("listitem").filter({ hasText: "可以只做施工图吗" });
  await expect(item).toContainText("已发布");
  await site.goto("/");
  await expect(site.getByRole("main")).toContainText("可以只做施工图吗");
  await item.getByRole("button", { name: /删除/ }).click();
  await admin.getByRole("alertdialog").getByRole("button", { name: "删除问题" }).click();
  // 弹窗开着时后面的列表是隐藏的，先等它关闭，才说明删除已经完成
  await expect(admin.getByRole("alertdialog")).toBeHidden();
  await expect(item).toHaveCount(0);
  await site.reload();
  await expect(site.getByRole("main")).not.toContainText("可以只做施工图吗");

  await admin.setViewportSize({ width: 390, height: 844 });
  const paths = ["/admin/content", "/admin/content/works/new", "/admin/content/services", "/admin/content/faqs", "/admin/settings"];
  for (const path of paths) {
    await admin.goto(path);
    await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(admin);
  }
  await admin.getByRole("button", { name: "保存", exact: true }).first().waitFor();
});

test("通知接收人和微信二维码可以在设置里改（R6-10）", async ({ page: admin, browser }) => {
  test.setTimeout(90_000);
  const email = await createUser("admin", "通知接收人");
  await adminLogin(admin, email);
  await admin.goto("/admin/settings");
  const recipients = panel(admin, "通知接收人");
  await recipients.getByRole("checkbox", { name: new RegExp(email) }).check();
  await recipients.getByRole("button", { name: "保存", exact: true }).click();
  await expect(recipients.getByText("已保存，立即生效")).toBeVisible();
  await admin.reload();
  await expect(recipients.getByRole("checkbox", { name: new RegExp(email) })).toBeChecked();

  const contact = panel(admin, "联系方式");
  await contact.getByLabel("选择要上传的文件").setInputFiles({
    name: "二维码.jpg",
    mimeType: "image/jpeg",
    buffer: await photo(600, 600),
  });
  await expect(contact.getByRole("img", { name: "微信二维码" })).toBeVisible({ timeout: 20_000 });
  await contact.getByRole("button", { name: "保存", exact: true }).click();
  await expect(contact.getByText("已保存，立即生效")).toBeVisible();
  const site = await visitor(browser);
  await site.goto("/about");
  await expect(site.getByRole("img", { name: /微信/ }).first()).toBeVisible();
});

test("R7-T14 作品说明清空后不能发送报价，补上后可以发送", async ({ page: admin }) => {
  test.setTimeout(90_000);
  const { quoteId } = await prepareProject(newEmail("statement"), "quoted");
  await adminLogin(admin, await createUser("admin", "负责人"));
  await saveSetting(admin, "作品说明", { 标准文本: "" });
  await admin.goto(`/admin/quotes/${quoteId}`);
  await admin.getByRole("button", { name: "新建版本" }).click();
  await admin.getByRole("button", { name: "保存报价" }).click();
  await expect(admin.getByText("在“设置”里填写作品说明")).toBeVisible();
  await expect(admin.getByRole("button", { name: "发送给客户" })).toHaveCount(0);
  const draft = admin.url();
  await saveSetting(admin, "作品说明", { 标准文本: "作品分为实际项目和自主设计两类。" });
  await admin.goto(draft);
  await admin.getByRole("button", { name: "发送给客户" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "确认发送" }).click();
  await expect(panel(admin, "附注：作品说明")).toContainText("作品分为实际项目和自主设计两类。");
});
