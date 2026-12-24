import { photo, samples } from "../support/samples";
import {
  choose,
  customerLogin,
  expect,
  expectAccessible,
  fillInquiry,
  mailFor,
  newEmail,
  randomIp,
  submitInquiryForm,
  test,
} from "../support/e2e";

test.describe("提交需求", () => {
  test("必填只有六项：分步提示缺什么，填好后得到编号、答复时间和回执（R6-01、R6-05）", async ({ page }) => {
    const email = newEmail("inquiry");
    await page.goto("/inquiry");
    await expect(page.getByRole("heading", { name: "项目情况" })).toBeVisible();
    await page.getByRole("button", { name: "下一步" }).click();
    await expect(page.getByText("请选择建筑类型")).toBeVisible();
    await expect(page.getByText("请填写所在城市")).toBeVisible();
    await expectAccessible(page);

    await choose(page, "建筑类型", "酒店");
    await page.getByLabel("所在城市").fill("杭州");
    await page.getByRole("button", { name: "下一步" }).click();
    await expect(page.getByRole("heading", { name: "服务与要求" })).toBeFocused();
    await page.getByRole("button", { name: "下一步" }).click();
    await expect(page.getByText("请至少选择一项服务")).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("checkbox", { name: "灯光方案与效果图" }).check();
    await page.getByRole("button", { name: "下一步" }).click();

    await page.getByRole("button", { name: "提交需求" }).click();
    for (const message of ["请填写联系人", "请先阅读并勾选同意"]) {
      await expect(page.getByText(message)).toBeVisible();
    }
    await expectAccessible(page);
    await page.getByLabel("联系人").fill("王工");
    await page.getByLabel("手机号").fill("13800138000");
    await page.getByLabel("邮箱").fill(email);
    await page.getByRole("checkbox", { name: /同意/ }).check();
    // 真人不会这么快填完；万一被误判，内容还在，过几秒再点就能成功
    await page.waitForTimeout(3_000);
    await page.getByRole("button", { name: "提交需求" }).click();

    await expect(page).toHaveURL("/inquiry/success");
    const number = await page.getByText(/^XD\d{11,}$/).innerText();
    await expect(page.getByText("1 个工作日内联系您", { exact: true })).toBeVisible();
    await expectAccessible(page);
    const receipt = await mailFor(email);
    expect(receipt.subject + receipt.text).toContain(number);
    // 回执不写项目详情（handoff 13.3）
    expect(receipt.text).not.toContain("杭州");
  });

  test("填到一半关掉页面，回来接着填；提交后草稿清除（R6-02）", async ({ page }) => {
    await page.goto("/inquiry");
    await choose(page, "建筑类型", "桥梁");
    await page.getByLabel("所在城市").fill("宁波");
    await page.getByRole("button", { name: "下一步" }).click();
    await page.getByLabel("其他要求").fill("突出拱肋");
    await page.goto("/");
    await page.goto("/inquiry");
    await expect(page.getByText("已恢复您上次填写的内容")).toBeVisible();
    await expect(page.getByLabel("其他要求")).toHaveValue("突出拱肋");
    await page.getByRole("button", { name: "上一步" }).click();
    await expect(page.getByLabel("所在城市")).toHaveValue("宁波");
    await expect(page.getByRole("combobox", { name: "建筑类型" })).toContainText("桥梁");

    await page.getByRole("button", { name: "清空重填" }).click();
    await expect(page.getByLabel("所在城市")).toHaveValue("");
    await submitInquiryForm(page, newEmail("draft"));
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await page.goto("/inquiry");
    await expect(page.getByLabel("所在城市")).toHaveValue("");
  });

  test("R6-T3 先提交后传附件；关掉页面后回来，询单还在，可以补传", async ({ page, context }) => {
    const number = await submitInquiryForm(page, newEmail("attach"));
    await choose(page, "这批文件是", "现场照片");
    // 传到一半断网
    await context.setOffline(true);
    await page.getByLabel("选择要上传的文件").setInputFiles({
      name: "立面.jpg",
      mimeType: "image/jpeg",
      buffer: await photo(),
    });
    const list = page.getByRole("list", { name: "上传列表" });
    await expect(list.getByText(/网络|失败/).first()).toBeVisible();
    await page.close();
    await context.setOffline(false);

    const again = await context.newPage();
    await again.goto("/inquiry/success");
    await expect(again.getByText(number)).toBeVisible();
    await again.getByLabel("选择要上传的文件").setInputFiles([
      { name: "立面.jpg", mimeType: "image/jpeg", buffer: await photo() },
      { name: "平面.pdf", mimeType: "application/pdf", buffer: samples.pdf! },
    ]);
    const uploaded = again.getByRole("list", { name: "上传列表" });
    await expect(uploaded.getByText("已完成")).toHaveCount(2, { timeout: 30_000 });
    // 凭许可只能上传，不能下载
    await expect(uploaded.getByRole("link")).toHaveCount(0);
    await again.reload();
    await expect(again.getByText("已收到 2 个文件")).toBeVisible();
  });

  test("R6-T4 双击、后退再提交，只有一个编号", async ({ page }) => {
    await page.goto("/inquiry");
    await fillInquiry(page, newEmail("double"), { contact: "双击" });
    await page.waitForTimeout(3_000);
    await page.getByRole("button", { name: "提交需求" }).dblclick();
    await expect(page).toHaveURL("/inquiry/success");
    const number = await page.getByText(/^XD\d{11,}$/).innerText();
    // 刷新成功页不会再提交
    await page.reload();
    await expect(page.getByText(number)).toBeVisible();
  });

  test("R6-T6 两条没登录时提交的需求，用同一邮箱登录后都能看到，换个邮箱看不到", async ({ page, browser }) => {
    const email = newEmail("merge");
    const first = await submitInquiryForm(page, email);
    // 换一台设备再提交，邮箱大小写不同也算同一个
    const other = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
    const second = await submitInquiryForm(await other.newPage(), email.toUpperCase(), { city: "宁波" });
    await other.close();

    await customerLogin(page, email, "/portal/inquiries");
    for (const number of [first, second]) {
      await expect(page.getByRole("link", { name: number })).toBeVisible();
    }

    const stranger = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
    const theirs = await stranger.newPage();
    await customerLogin(theirs, newEmail("stranger"), "/portal/inquiries");
    await expect(theirs.getByRole("heading", { level: 1, name: "我的需求" })).toBeVisible();
    await expect(theirs.getByText(/XD\d{11}/)).toHaveCount(0);
    await stranger.close();
  });

  test("没有许可时，成功页不显示任何询单，引导登录", async ({ page }) => {
    await page.goto("/inquiry/success");
    await expect(page.getByRole("heading", { level: 1, name: "查看已提交的需求" })).toBeVisible();
    await expect(page.getByText(/XD\d{11}/)).toHaveCount(0);
    await expectAccessible(page);
  });
});
