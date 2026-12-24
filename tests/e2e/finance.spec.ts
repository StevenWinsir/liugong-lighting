import type { Locator, Page } from "@playwright/test";
import {
  adminLogin,
  another,
  createUser,
  customerLogin,
  expect,
  expectAccessible,
  newEmail,
  prepareProject,
  staffPassword,
  test,
} from "../support/e2e";
import { photo } from "../support/samples";

test.use({ actionTimeout: 15_000 });

const panel = (page: Page, name: string): Locator => page.getByRole("region", { name, exact: true });
const submit = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("button", { name, exact: true }).click();

async function pay(admin: Page, amount?: string) {
  await panel(admin, "收款计划").getByRole("button", { name: "登记收款" }).click();
  if (amount) await admin.getByLabel("实收金额（元）").fill(amount);
  await submit(admin, "登记");
  await expect(admin.getByRole("dialog")).toHaveCount(0);
}

test("E6 登记合同和收款、冲销录错的一笔，结清后客户下载正式版", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const email = newEmail("settle");
  const { projectId, deliverableId, finalId } = await prepareProject(email, "in_review");
  const deliverablePath = `/portal/projects/${projectId}/deliverables/${deliverableId}`;
  await customerLogin(page, email, `/login?next=${encodeURIComponent(deliverablePath)}`);
  await page.getByRole("button", { name: "确认这一版" }).click();
  await submit(page, "确认");
  await expect(page.getByText("款项结清后，正式版会在下面开放下载")).toBeVisible();
  await expect(page.getByRole("link", { name: /下载正式版/ })).toHaveCount(0);
  expect((await page.request.get(`/api/files/${finalId}/download`)).status()).toBe(409);

  // 客户填写开票信息
  await page.goto("/portal/account");
  await page.getByLabel("发票抬头").fill("某某置业有限公司");
  await page.getByLabel("税号").fill("123");
  await page.getByRole("button", { name: "更新开票信息" }).click();
  await expect(page.getByText("税号应为 15 至 20 位数字和字母")).toBeVisible();
  await page.getByLabel("税号").fill("91330100MA2ABCDE1X");
  await page.getByLabel("收票邮箱").fill("fapiao@example.com");
  await page.getByRole("button", { name: "更新开票信息" }).click();
  await expect(page.getByText("开票信息已保存")).toBeVisible();
  await expectAccessible(page);

  // R8-T1：合计不一致时不能保存
  const admin = await another(browser);
  await adminLogin(admin, await createUser("admin", "负责人"));
  await admin.goto(`/admin/projects/${projectId}`);
  await expect(panel(admin, "合同与收款")).toContainText("还没有登记");
  await admin.getByRole("link", { name: "登记合同和收款" }).click();
  await admin.getByRole("link", { name: "登记合同", exact: true }).click();
  await expect(admin.getByText("与合同金额一致")).toBeVisible();
  await admin.getByLabel("合同金额（元）").fill("10000");
  const plans = admin.getByRole("list", { name: "收款节点" }).getByRole("listitem");
  await plans.nth(0).getByLabel("应收金额（元）").fill("4000");
  await plans.nth(1).getByLabel("应收金额（元）").fill("3000");
  await plans.nth(2).getByLabel("应收金额（元）").fill("2000");
  await admin.getByRole("button", { name: "保存合同" }).click();
  await expect(admin.getByText(/各节点合计还差 ¥1,000\.00/).first()).toBeVisible();
  await expectAccessible(admin);
  await plans.nth(2).getByLabel("应收金额（元）").fill("3000");
  await plans.nth(0).getByLabel("应收日期").fill("2026-01-05");
  await admin.getByRole("button", { name: "保存合同" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "合同与收款" })).toBeVisible();
  await expect(panel(admin, "收款计划")).toContainText("已逾期");

  // R8-T2：部分收款、冲销、重新登记
  await panel(admin, "收款计划").getByRole("button", { name: "登记收款" }).click();
  await admin.getByLabel("实收金额（元）").fill("4000.01");
  await admin
    .getByRole("dialog")
    .getByLabel("选择要上传的文件")
    .setInputFiles({ name: "回单.jpg", mimeType: "image/jpeg", buffer: await photo() });
  // 登记后不能补凭证，没传完时要拦住
  await submit(admin, "登记");
  await expect(admin.getByRole("dialog")).toContainText("还有文件没有传完");
  await expect(admin.getByRole("dialog").getByText("已完成", { exact: true })).toBeVisible({ timeout: 30_000 });
  await submit(admin, "登记");
  await expect(admin.getByRole("dialog")).toContainText("还剩 ¥4,000.00 未收");
  await admin.getByLabel("实收金额（元）").fill("1500");
  await submit(admin, "登记");
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  const records = admin.getByRole("list", { name: "收款记录" });
  await expect(records).toContainText("回单.jpg");
  await expect(panel(admin, "收款计划")).toContainText("¥2,500.00");
  await admin.getByRole("button", { name: /^冲销/ }).click();
  await admin.getByLabel("冲销原因").fill("金额录错");
  await submit(admin, "冲销");
  await expect(records).toContainText("冲销记录");
  await expect(records).toContainText("金额录错");
  await expectAccessible(admin);
  await pay(admin);
  await pay(admin);
  await page.goto(`/portal/projects/${projectId}`);
  await expect(panel(page, "合同与付款")).toContainText("¥7,000.00");
  await expect(panel(page, "合同与付款")).not.toContainText("金额录错");
  expect((await page.request.get(`/api/files/${finalId}/download`)).status()).toBe(409);
  await pay(admin);
  await expect(panel(admin, "收款计划")).toContainText("款项已结清");
  await expect(panel(admin, "正式版开放情况")).toContainText("已开放");

  // 登记并开具发票
  await admin.getByRole("button", { name: "登记发票" }).click();
  await expect(admin.getByLabel("发票抬头")).toHaveValue("某某置业有限公司");
  await submit(admin, "登记");
  await admin.getByRole("button", { name: /^登记已开具/ }).click();
  await admin.getByLabel("发票号码").fill("26112000000012345678");
  await admin
    .getByRole("dialog")
    .getByLabel("选择要上传的文件")
    .setInputFiles({ name: "发票.jpg", mimeType: "image/jpeg", buffer: await photo() });
  await expect(admin.getByRole("dialog").getByText("已完成", { exact: true })).toBeVisible({ timeout: 30_000 });
  await submit(admin, "登记");
  await expect(admin.getByRole("list", { name: "发票列表" })).toContainText("已开具");

  // R8-T3：客户立即可以下载，下载的就是工作室上传的原文件
  await page.reload();
  await expect(panel(page, "合同与付款")).toContainText("款项已结清");
  await expect(panel(page, "合同与付款").getByRole("link", { name: /发票\.jpg/ })).toBeVisible();
  await expectAccessible(page);
  await page.goto(deliverablePath);
  const link = page.getByRole("link", { name: /^下载正式版/ });
  await expect(link).toBeVisible();
  await expectAccessible(page);
  const [mine, original] = await Promise.all(
    [page, admin].map(async (viewer) => viewer.request.get((await link.getAttribute("href"))!)),
  );
  expect(mine!.status()).toBe(200);
  expect((await mine!.body()).equals(await original!.body())).toBe(true);

  await admin.goto("/admin/payments?state=settled");
  await expect(admin.getByRole("region", { name: "收款节点列表" })).toContainText("项目");
  await expectAccessible(admin);
});

test("R8-04 提前放行和收回；设计师看不到合同与收款", async ({ page: admin, browser }) => {
  test.setTimeout(120_000);
  const { projectId, designer } = await prepareProject(newEmail("release"), "started");
  await adminLogin(admin, await createUser("admin", "负责人"));
  await admin.goto(`/admin/projects/${projectId}/finance`);
  await admin.getByRole("button", { name: "提前放行" }).click();
  await submit(admin, "放行");
  await expect(admin.getByText("请填写放行理由")).toBeVisible();
  await admin.getByLabel("放行理由").fill("长期合作客户");
  await submit(admin, "放行");
  await expect(panel(admin, "正式版开放情况")).toContainText("由 负责人 放行");
  await expectAccessible(admin);
  await admin.getByRole("button", { name: "收回放行" }).click();
  await admin.getByRole("alertdialog").getByRole("button", { name: "收回放行" }).click();
  await expect(panel(admin, "正式版开放情况")).toContainText("未开放");

  const staff = await another(browser);
  await staffPassword(staff, designer);
  await expect(staff.getByRole("heading", { name: "工作台" })).toBeVisible();
  await staff.goto(`/admin/projects/${projectId}`);
  await expect(panel(staff, "计划")).toBeVisible();
  await expect(staff.getByText("合同与收款")).toHaveCount(0);
  for (const path of [`/admin/projects/${projectId}/finance`, `/admin/projects/${projectId}/finance/contract`, "/admin/payments"]) {
    await staff.goto(path);
    await expect(staff.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
  }
});
