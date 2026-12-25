import {
  adminLogin,
  another,
  createUser,
  expect,
  expectAccessible,
  newEmail,
  prepareProject,
  staffPassword,
  test,
} from "../support/e2e";

test.use({ actionTimeout: 15_000 });

test("R8-05、R8-06 看板按月查看、口径写在页面上，导出 Excel 并留下审计", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const { designer } = await prepareProject(newEmail("report"), "started");
  await adminLogin(page, await createUser("admin", "负责人"));
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { level: 1, name: "看板" })).toBeVisible();
  await expect(page.getByRole("region", { name: "统计口径" })).toContainText("已成交除以有效询单");
  await expect(page.getByRole("region", { name: "每月数据" }).getByRole("row")).toHaveCount(13);
  await expectAccessible(page);
  // 柱子能用键盘选中并显示数值，点击后切换月份
  const bars = page.getByRole("list", { name: "询单数（条）" }).getByRole("link");
  await expect(bars).toHaveCount(12);
  await bars.last().focus();
  await expect(bars.last().getByText(/条$/)).toBeVisible();
  await bars.nth(9).click();
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/);
  await page.getByRole("link", { name: "下个月" }).click();
  await expect(page.getByRole("link", { name: "上个月" })).toBeVisible();

  for (const label of ["询单", "项目", "收款"]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: `导出${label}` }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(new RegExp(`^${label}-\\d{8}\\.xlsx$`));
  }
  await page.goto("/admin/audit?type=report");
  await expect(page.getByRole("region", { name: "审计日志" })).toContainText("导出 Excel");
  await page.getByText("查看", { exact: true }).first().click();
  await expect(page.getByRole("region", { name: "审计日志" })).toContainText('"rows"');
  await expectAccessible(page);

  // 设计师看不到入口，直接打开也没有内容
  const staff = await another(browser);
  await staffPassword(staff, designer);
  await expect(staff.getByRole("heading", { name: "工作台" })).toBeVisible();
  await expect(staff.getByRole("link", { name: "看板" })).toHaveCount(0);
  for (const path of ["/admin/reports", "/admin/audit"]) {
    await staff.goto(path);
    await expect(staff.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
  }
  expect((await staff.request.get("/api/exports/payments")).status()).toBe(404);
});
