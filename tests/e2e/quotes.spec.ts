import type { Locator, Page } from "@playwright/test";
import {
  adminLogin,
  another,
  choose,
  createUser,
  customerLogin,
  expect,
  expectAccessible,
  mailFor,
  newEmail,
  prepareProject,
  submitInquiryForm,
  test,
  unique,
} from "../support/e2e";
import { photo } from "../support/samples";

// 找不到按钮时尽快失败，不等到整条用例超时
test.use({ actionTimeout: 15_000 });

const panel = (page: Page, name: string): Locator => page.getByRole("region", { name, exact: true });
const confirm = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("button", { name, exact: true }).click();

test("E4 编制报价、发送、客户接受、自动立项", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const email = newEmail("quote");
  const number = await submitInquiryForm(page, email, { contact: "赵工", city: "南京" });
  const designer = `设计师${unique()}`;
  await createUser("designer", designer);
  const admin = await another(browser);
  await adminLogin(admin, await createUser("admin", "负责人"));
  await admin.goto(`/admin/inquiries?q=${number}`);
  await admin.getByRole("link", { name: number }).click();
  await expect(panel(admin, "报价")).toContainText("开始评估后可以编制报价");
  await admin.getByRole("button", { name: "开始评估" }).click();
  await choose(admin, "负责人", designer);
  await confirm(admin, "开始评估");

  await admin.getByRole("button", { name: "编制报价" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "编辑报价" })).toBeVisible();
  await expectAccessible(admin);
  // 从询单带入了客户名称和所需服务
  await expect(admin.getByLabel("客户名称")).toHaveValue("赵工");
  const first = admin.getByRole("listitem", { name: "第 1 项" });
  await expect(first.getByLabel("名称")).toHaveValue("灯光方案与效果图");
  // 不填单价可以保存，但不能发送
  await admin.getByRole("button", { name: "保存报价" }).click();
  await expect(admin.getByText("发送前还要")).toBeVisible();
  await expect(admin.getByRole("button", { name: "发送给客户" })).toHaveCount(0);
  await admin.getByRole("link", { name: "编辑报价" }).click();

  await first.getByLabel("数量").fill("2.5");
  await first.getByLabel("单价（元）").fill("12.345");
  await admin.getByRole("button", { name: "保存报价" }).click();
  await expect(first.getByText("请填写单价，最多两位小数")).toBeVisible();
  await expect(first.getByLabel("单价（元）")).toBeFocused();
  await first.getByLabel("单价（元）").fill("1234.56");
  await admin.getByRole("button", { name: "增加一项" }).click();
  const second = admin.getByRole("listitem", { name: "第 2 项" });
  await second.getByLabel("名称").fill("施工图深化");
  await second.getByLabel("单价（元）").fill("8000");
  await admin.getByLabel("优惠").fill("86.4");
  await admin.getByLabel("税率").fill("6");
  await admin.getByLabel("时间安排").fill("首笔款到账后 20 个工作日");
  await admin.getByLabel("内部备注").fill("内部备注：最低九折");
  await expect(admin.getByText("¥11,660.00")).toBeVisible();
  // R7-T2：改掉浏览器提交的内容，塞进假的总额
  let tampered = 0;
  await admin.route("**/admin/quotes/**", async (route) => {
    const body = route.request().postData();
    if (route.request().method() !== "POST" || !body?.includes('"items"')) return route.fallback();
    tampered++;
    await route.continue({ postData: body.replace('{"quoteId"', '{"total":1,"subtotal":1,"tax":0,"quoteId"') });
  });
  await admin.getByRole("button", { name: "保存报价" }).click();
  await expect(panel(admin, "报价内容")).toContainText("¥11,660.00");
  expect(tampered).toBe(1);
  await expectAccessible(admin);

  await admin.getByRole("button", { name: "发送给客户" }).click();
  await expect(admin.getByRole("dialog")).toContainText("总额 ¥11,660.00");
  await confirm(admin, "确认发送");
  await expect(admin.getByRole("main")).toContainText("已发送");
  // R7-T3：发送后不能再编辑
  await expect(admin.getByRole("link", { name: "编辑报价" })).toHaveCount(0);
  const quoteUrl = admin.url();
  await admin.goto(`${quoteUrl}/edit`);
  await expect(admin).toHaveURL(quoteUrl);

  await expect(async () => {
    expect((await mailFor(email, "报价")).text).toContain("有效期 15 天");
  }).toPass({ timeout: 30_000 });
  await customerLogin(page, email);
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText("等您答复的报价");
  await expectAccessible(page);
  await page.getByRole("list", { name: "等您答复的报价" }).getByRole("link").click();
  await expect(panel(page, "报价内容")).toContainText("¥11,660.00");
  await expect(panel(page, "附注：作品说明")).toContainText("设计作品展示我们的设计深度");
  await expectAccessible(page);
  // R7-T11：给客户的页面里没有内部内容
  const html = await (await page.request.get(page.url())).text();
  for (const secret of ["最低九折", "内部备注", designer]) expect(html).not.toContain(secret);

  // R7-03：PDF 由后台生成
  const download = page.getByRole("link", { name: /^下载 PDF/ });
  await expect(async () => {
    await page.reload();
    await expect(download).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 40_000 });
  const pdf = await page.request.get((await download.getAttribute("href"))!);
  expect(pdf.ok()).toBe(true);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await page.getByRole("button", { name: "接受报价" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("¥11,660.00");
  await expect(dialog).toContainText("¥4,664.00");
  await expect(dialog).toContainText("3 次");
  // 弹窗的出现动画结束后再检查对比度
  await expect(dialog).toHaveCSS("opacity", "1");
  await expectAccessible(page);
  await confirm(page, "确认接受");
  await expect(page.getByText("您已接受这份报价")).toBeVisible();
  await page.getByRole("link", { name: "查看项目" }).click();
  await expect(page.getByText("项目已经建立，我们正在安排开工。")).toBeVisible();
  await expectAccessible(page);

  await admin.reload();
  await expect(admin.getByText(/已建立项目 XM\d+/)).toBeVisible();
  await expect(panel(admin, "客户答复")).toContainText("客户本人");
  await admin.getByRole("link", { name: "查看项目" }).click();
  await expect(admin.getByRole("main")).toContainText("待启动");
  await expect(panel(admin, "计划")).toContainText(designer);
});

test("R7-T4 客户停在旧版页面，管理员发出新版后点接受被拒绝，按提示看到新版和不同之处", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const email = newEmail("stale");
  const { quoteId, quoteNumber } = await prepareProject(email, "quoted");
  await customerLogin(page, email, `/login?next=${encodeURIComponent(`/portal/quotes/${quoteId}`)}`);
  await page.getByRole("button", { name: "接受报价" }).click();

  const admin = await another(browser);
  await adminLogin(admin, await createUser("admin", "负责人"));
  await admin.goto(`/admin/quotes/${quoteId}`);
  await admin.getByRole("button", { name: "新建版本" }).click();
  await admin.getByRole("listitem", { name: "第 2 项" }).getByLabel("单价（元）").fill("7000");
  await admin.getByRole("button", { name: "保存报价" }).click();
  await expect(panel(admin, "与第 1 版的不同")).toContainText("¥7,000.00");
  await expectAccessible(admin);
  await admin.getByRole("button", { name: "发送给客户" }).click();
  await confirm(admin, "确认发送");
  await expect(panel(admin, "全部版本")).toContainText("已被替代");

  await confirm(page, "确认接受");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("请查看最新报价");
  await page.getByRole("dialog").getByRole("button", { name: "关闭" }).click();
  await expect(page.getByText("这是旧版本，已经不能答复")).toBeVisible();
  await expect(page.getByRole("button", { name: "接受报价" })).toHaveCount(0);
  await page.getByRole("link", { name: "查看第 2 版" }).click();
  await expect(panel(page, "与第 1 版的不同")).toContainText("¥7,000.00");
  await expectAccessible(page);

  await page.getByRole("button", { name: "不接受" }).click();
  await confirm(page, "提交");
  await expect(page.getByText("请填写原因")).toBeVisible();
  await page.getByRole("dialog").getByLabel("原因").fill("预算不够，想先做两个立面");
  await confirm(page, "提交");
  await expect(page.getByText("您写的原因：预算不够，想先做两个立面")).toBeVisible();
  await admin.reload();
  await expect(panel(admin, "客户答复")).toContainText("预算不够，想先做两个立面");
  await admin.goto(`/admin/quotes?q=${quoteNumber}`);
  await expect(admin.getByRole("region", { name: "报价列表" })).toContainText("已拒绝");
  await expectAccessible(admin);
});

test("R7-T5 连续多次点击接受，只产生一个项目", async ({ page, context }) => {
  test.setTimeout(60_000);
  const email = newEmail("double");
  const { quoteId, title } = await prepareProject(email, "quoted");
  await customerLogin(page, email, `/login?next=${encodeURIComponent(`/portal/quotes/${quoteId}`)}`);
  await expect(page.getByRole("button", { name: "接受报价" })).toBeVisible();
  // 两个标签页同时停在确认弹窗，再一起点
  const other = await context.newPage();
  await other.goto(`/portal/quotes/${quoteId}`);
  for (const tab of [page, other]) await tab.getByRole("button", { name: "接受报价" }).click();
  await Promise.all(
    [page, other].map((tab) => tab.getByRole("dialog").getByRole("button", { name: "确认接受" }).dblclick()),
  );
  for (const tab of [page, other]) await expect(tab.getByText("您已接受这份报价")).toBeVisible();
  await page.goto("/portal/projects");
  const projects = page.getByRole("list", { name: "我的项目" });
  await expect(projects.getByRole("listitem")).toHaveCount(1);
  await expect(projects).toContainText(title);
  await expectAccessible(page);
});

test("R7-T6 管理员不能代客户接受，只能上传凭证登记为线下确认", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const email = newEmail("offline");
  const { quoteId } = await prepareProject(email, "quoted");
  const admin = await another(browser);
  await adminLogin(admin, await createUser("admin", "登记人"));
  await admin.goto(`/admin/quotes/${quoteId}`);
  await expect(admin.getByRole("button", { name: "接受报价" })).toHaveCount(0);
  await admin.getByRole("button", { name: "登记线下确认" }).click();
  await admin.getByRole("radio", { name: /^接受报价/ }).check();
  await confirm(admin, "登记");
  await expect(admin.getByText("请填写确认经过")).toBeVisible();
  await expect(admin.getByText("请上传凭证")).toBeVisible();
  await admin.getByLabel("确认经过").fill("12 月 20 日李工在微信回复同意");
  await admin
    .getByLabel("选择要上传的文件")
    .setInputFiles({ name: "聊天截图.jpg", mimeType: "image/jpeg", buffer: await photo() });
  await expect(admin.getByRole("dialog").getByText("已完成")).toBeVisible({ timeout: 30_000 });
  await confirm(admin, "登记");
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await expect(panel(admin, "客户答复")).toContainText("线下确认");
  await expect(panel(admin, "客户答复")).toContainText("登记人");
  await expect(panel(admin, "客户答复").getByRole("list", { name: "凭证" })).toContainText("聊天截图.jpg");
  await expectAccessible(admin);

  await customerLogin(page, email, `/login?next=${encodeURIComponent(`/portal/quotes/${quoteId}`)}`);
  await expect(page.getByText("这份报价已由工作室登记为线下确认")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("微信回复同意");
});
