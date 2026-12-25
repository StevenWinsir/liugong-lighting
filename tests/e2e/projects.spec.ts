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
  staffPassword,
  test,
} from "../support/e2e";
import { photo, samples } from "../support/samples";

// 找不到按钮时尽快失败，不等到整条用例超时
test.use({ actionTimeout: 15_000 });

const panel = (page: Page, name: string): Locator => page.getByRole("region", { name, exact: true });
const confirm = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
const loginTo = (page: Page, email: string, path: string) =>
  customerLogin(page, email, `/login?next=${encodeURIComponent(path)}`);

/** 在准备区上传一个预览版和一个正式版，再提交审核 */
async function submitVersion(staff: Page, version: number, note: string) {
  const prepare = panel(staff, `准备第 ${version} 版`);
  await prepare
    .getByRole("region", { name: "预览版" })
    .getByLabel("选择要上传的文件")
    .setInputFiles({ name: `南立面-${version}.jpg`, mimeType: "image/jpeg", buffer: await photo() });
  await prepare
    .getByRole("region", { name: "正式版" })
    .getByLabel("选择要上传的文件")
    .setInputFiles({
      name: `南立面-${version}.dwg`,
      mimeType: "application/octet-stream",
      buffer: Buffer.concat([samples.dwg!, Buffer.from(`第 ${version} 版`)]),
    });
  await expect(prepare.getByRole("list", { name: "准备中的预览版" })).toContainText(`南立面-${version}.jpg`, {
    timeout: 30_000,
  });
  await expect(prepare.getByRole("list", { name: "准备中的正式版" })).toContainText(`南立面-${version}.dwg`, {
    timeout: 30_000,
  });
  // 文件名在校验期间就会显示；出现下载按钮才说明已通过校验、可以提交
  for (const [list, name] of [["准备中的预览版", `南立面-${version}.jpg`], ["准备中的正式版", `南立面-${version}.dwg`]] as const) {
    await expect(
      prepare.getByRole("list", { name: list }).getByRole("link", { name: `下载 ：${name}` }),
    ).toBeVisible({ timeout: 30_000 });
  }
  await prepare.getByLabel("版本说明").fill(note);
  await prepare.getByRole("button", { name: "提交给客户审核" }).click();
  await expect(panel(staff, `第 ${version} 版`)).toContainText(note);
}

test("E5 上传成果、客户要求修改、上传新版、客户确认", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const email = newEmail("review");
  const { projectId, designer } = await prepareProject(email, "started");
  // 设计师能完成日常工作，不需要管理员
  const staff = await another(browser);
  await staffPassword(staff, designer);
  await expect(staff.getByRole("heading", { name: "工作台" })).toBeVisible();
  await staff.goto(`/admin/projects/${projectId}`);
  await expect(staff.getByRole("button", { name: "暂停项目" })).toHaveCount(0);
  await staff.getByRole("button", { name: "添加成果" }).click();
  await staff.getByLabel("名称").fill("南立面效果图");
  await choose(staff, "成果类型", "效果图");
  await confirm(staff, "添加");
  await staff.getByRole("link", { name: "南立面效果图" }).click();
  await expect(panel(staff, "准备第 1 版")).toBeVisible();
  await expectAccessible(staff);
  await panel(staff, "准备第 1 版").getByLabel("版本说明").fill("空的");
  await staff.getByRole("button", { name: "提交给客户审核" }).click();
  await expect(staff.getByText("请先上传至少一个预览版文件")).toBeVisible();
  await submitVersion(staff, 1, "第一稿，屋顶偏亮");
  await expectAccessible(staff);

  await expect(async () => {
    expect((await mailFor(email, "成果")).text).toContain("南立面效果图");
  }).toPass({ timeout: 30_000 });
  await customerLogin(page, email);
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText("等您审核的成果");
  await expectAccessible(page);
  await page.getByRole("list", { name: "等您审核的成果" }).getByRole("link").click();
  // 水印由后台生成，页面会自动显示
  await expect(page.getByText("请审核第 1 版")).toBeVisible({ timeout: 30_000 });
  const review = page.getByRole("img", { name: "南立面-1.jpg的审核稿" });
  await expect(async () => {
    expect(await review.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }).toPass();
  await expect(page.getByRole("main")).toContainText("剩余修改 3 次");
  await expect(panel(page, "第 1 版正式版文件")).toContainText("款项结清后，才能下载");
  await expectAccessible(page);
  await page.getByRole("button", { name: "提出修改意见" }).click();
  await confirm(page, "提交意见");
  await expect(page.getByText("请至少写一条修改意见")).toBeVisible();
  await page.getByLabel("修改意见 1").fill("屋顶线条太亮，压低一些");
  await page.getByRole("button", { name: "再加一条" }).click();
  await page.getByLabel("修改意见 2").fill("入口雨棚补一组暖光");
  await confirm(page, "提交意见");
  await expect(page.getByText("我们正在按意见修改")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("剩余修改 2 次");

  await staff.reload();
  await expect(panel(staff, "第 1 版")).toContainText("入口雨棚补一组暖光");
  await staff.getByRole("button", { name: /^写处理说明\s*：屋顶线条太亮/ }).click();
  await staff.getByRole("dialog").getByLabel("处理说明").fill("已从 100% 降到 60%");
  await confirm(staff, "保存");
  await expect(panel(staff, "第 1 版")).toContainText("处理：已从 100% 降到 60%");
  await submitVersion(staff, 2, "按意见调整");
  const finalHref = await staff
    .getByRole("region", { name: "第 2 版正式版" })
    .getByRole("link", { name: /^下载/ })
    .getAttribute("href");

  await page.reload();
  await expect(page.getByText("请审核第 2 版")).toBeVisible({ timeout: 30_000 });
  // R7-T10：客户下载的是带水印的审核稿，和工作室下载的原文件不同
  const previewHref = (await panel(page, "第 2 版").getByRole("link", { name: /^下载审核稿/ }).getAttribute("href"))!;
  const [copy, original] = await Promise.all([page.request.get(previewHref), staff.request.get(previewHref)]);
  expect(decodeURIComponent(copy.headers()["content-disposition"]!)).toContain("审核稿-南立面-2.jpg");
  expect((await copy.body()).equals(await original.body())).toBe(false);
  await page.getByText("第 1 版", { exact: true }).click();
  await expect(panel(page, "之前的版本")).toContainText("处理：已从 100% 降到 60%");
  await expectAccessible(page);
  await page.getByRole("button", { name: "确认这一版" }).click();
  await confirm(page, "确认");
  await expect(page.getByText("这项成果已经确认")).toBeVisible();
  // R7-T10：没有结清时，正式版不能下载，并说明原因
  const refused = await page.request.get(finalHref!);
  expect(refused.status()).toBe(409);
  expect(await refused.text()).toContain("款项结清后");

  // R7-T7、T9：记录完整，确认后不能再换文件
  await staff.reload();
  await expect(staff.getByLabel("选择要上传的文件")).toHaveCount(0);
  const record = panel(staff, "第 2 版").getByRole("region", { name: "第 2 版审核记录" });
  await expect(record).toContainText("客户本人");
  await record.getByText("当时的文件清单和校验值").click();
  await expect(record).toContainText("南立面-2.dwg");
  await expect(panel(staff, "状态记录")).toContainText("客户提出 2 条修改意见");
  await expect(panel(staff, "状态记录")).toContainText("客户确认第 2 版");
  await expectAccessible(staff);
});

test("R7-T8 修改次数用完后提示另行报价，管理员放行后可以继续提", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const email = newEmail("limit");
  const { projectId, deliverableId } = await prepareProject(email, "in_review", { includedRevisions: 0 });
  await loginTo(page, email, `/portal/projects/${projectId}/deliverables/${deliverableId}`);
  await expect(page.getByText("约定的修改次数已经用完，继续修改需要另行报价")).toBeVisible();
  await expect(page.getByRole("button", { name: "提出修改意见" })).toHaveCount(0);

  const admin = await another(browser);
  await adminLogin(admin, await createUser("admin", "负责人"));
  await admin.goto(`/admin/projects/${projectId}/deliverables/${deliverableId}`);
  await expect(admin.getByRole("button", { name: "确认这一版" })).toHaveCount(0);
  await admin.getByRole("button", { name: "增加修改次数" }).click();
  await admin.getByRole("dialog").getByLabel("理由").fill("老客户，赠送一次");
  await confirm(admin, "增加");
  await expect(panel(admin, "成果信息")).toContainText("另放行 1 次");

  await page.reload();
  await page.getByRole("button", { name: "提出修改意见" }).click();
  await page.getByLabel("修改意见 1").fill("再暖一点");
  await confirm(page, "提交意见");
  await expect(page.getByText("我们正在按意见修改")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("老客户，赠送一次");
});

test("R7-10 项目留言：内部留言标记明显不同，客户看不到", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const email = newEmail("message");
  const { projectId } = await prepareProject(email, "started");
  const admin = await another(browser);
  await adminLogin(admin, await createUser("admin", "负责人"));
  await admin.goto(`/admin/projects/${projectId}`);
  const messages = panel(admin, "项目留言");
  await messages.getByLabel("写留言").fill("成本只够再改一次");
  await messages.getByRole("button", { name: "发布留言" }).click();
  await expect(messages.getByText("请选择谁能看到")).toBeVisible();
  await messages.getByRole("radio", { name: /^仅内部可见/ }).check();
  await messages.getByRole("button", { name: "发布留言" }).click();
  const internal = messages.getByRole("listitem").filter({ hasText: "成本只够再改一次" });
  await expect(internal).toContainText("仅内部可见");
  // 每条都要重新选，不沿用上一条的
  await expect(messages.getByRole("radio", { checked: true })).toHaveCount(0);
  await messages.getByLabel("写留言").fill("本周五给第一稿");
  await messages.getByRole("radio", { name: /^客户可见/ }).check();
  await messages.getByRole("button", { name: "发布留言" }).click();
  const shared = messages.getByRole("listitem").filter({ hasText: "本周五给第一稿" });
  await expect(shared).toContainText("客户可见");
  const colorOf = (item: Locator) => item.evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(await colorOf(internal)).not.toBe(await colorOf(shared));
  await expectAccessible(admin);

  await loginTo(page, email, `/portal/projects/${projectId}`);
  await expect(panel(page, "留言")).toContainText("本周五给第一稿");
  const html = await (await page.request.get(page.url())).text();
  for (const secret of ["成本只够再改一次", "仅内部可见"]) expect(html).not.toContain(secret);
  await page.getByLabel("给工作室留言").fill("好的，期待");
  await page.getByRole("button", { name: "发送留言" }).click();
  await expect(panel(page, "留言").getByRole("list", { name: "留言" })).toContainText("好的，期待");
  await expect(page.getByLabel("给工作室留言")).toHaveValue("");
  await expectAccessible(page);
});

test("项目计划：里程碑、成员、暂停与恢复，必交成果没确认不能交付", async ({ page: admin }) => {
  test.setTimeout(90_000);
  const { projectId, designer } = await prepareProject(newEmail("plan"), "in_review");
  const drafter = `深化${Date.now()}`;
  await createUser("designer", drafter);
  await adminLogin(admin, await createUser("admin", "负责人"));
  await admin.goto(`/admin/projects/${projectId}`);
  await expect(panel(admin, "成果")).toContainText("第 1 版");
  await expect(panel(admin, "计划")).toContainText(designer.replace(/^designer-(.*)@.*/, "设计师$1"));
  await admin.getByRole("button", { name: "修改计划" }).click();
  await admin.getByLabel("计划开始").fill("2027-03-10");
  await admin.getByLabel("计划交付").fill("2027-03-01");
  await confirm(admin, "保存计划");
  await expect(admin.getByText("计划交付日期不能早于开始日期")).toBeVisible();
  await admin.getByLabel("计划交付").fill("2027-04-01");
  await confirm(admin, "保存计划");
  await expect(panel(admin, "计划")).toContainText("2027-04-01");

  await admin.getByRole("button", { name: "添加里程碑" }).click();
  await admin.getByLabel("名称").fill("方案设计");
  await admin.getByLabel("计划日期").fill("2027-03-15");
  await confirm(admin, "保存");
  await expect(panel(admin, "里程碑")).toContainText("方案设计");
  await admin.getByRole("button", { name: "添加成员" }).click();
  await choose(admin, "成员", drafter);
  await choose(admin, "分工", "施工图深化");
  await confirm(admin, "添加");
  await expect(panel(admin, "成员")).toContainText(drafter);
  await expectAccessible(admin);

  await admin.getByRole("button", { name: "转为已交付" }).click();
  await confirm(admin, "转为已交付");
  await expect(admin.getByText("还有 1 项必交成果没有确认")).toBeVisible();
  await admin.getByRole("dialog").getByRole("button", { name: "关闭" }).click();
  await admin.getByRole("button", { name: "暂停项目" }).click();
  await admin.getByLabel("原因").fill("业主调整外立面");
  await confirm(admin, "暂停项目");
  await expect(admin.getByRole("button", { name: "恢复项目" })).toBeVisible();
  await admin.goto(`/admin/projects?q=${encodeURIComponent("项目")}&status=paused`);
  await expect(admin.getByRole("region", { name: "项目列表" })).toContainText("已暂停");
  await expectAccessible(admin);
});

test("E7 客户甲看不到客户乙的报价、项目、成果和文件", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const owner = newEmail("owner");
  const data = await prepareProject(owner, "in_review");
  await customerLogin(page, newEmail("stranger"));
  await expect(page).toHaveURL("/portal");
  const pages = [
    `/portal/quotes/${data.quoteId}`,
    `/portal/projects/${data.projectId}`,
    `/portal/projects/${data.projectId}/deliverables/${data.deliverableId}`,
  ];
  for (const path of pages) {
    const response = await page.goto(path);
    await expect(page.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
    expect(await response!.text()).not.toContain(data.title);
  }
  for (const fileId of [data.previewId, data.finalId]) {
    for (const action of ["download", "thumbnail", "thumbnail?size=large"]) {
      const response = await page.request.get(`/api/files/${fileId}/${action}`);
      expect(response.status(), `${fileId} ${action}`).toBe(404);
    }
  }
  for (const list of ["/portal", "/portal/quotes", "/portal/projects"]) {
    await page.goto(list);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(data.title);
  }
  // 换成主人就能看到，确认上面的地址是真实存在的
  const real = await another(browser);
  await loginTo(real, owner, pages[1]!);
  await expect(real.getByRole("heading", { level: 1, name: data.title })).toBeVisible();
});
