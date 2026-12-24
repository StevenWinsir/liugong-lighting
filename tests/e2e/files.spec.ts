import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { uploadPolicy } from "../../src/config/upload";
import { executable, photo, samples } from "../support/samples";
import {
  adminLogin,
  createUser,
  customerLogin,
  expectAccessible,
  helper,
  mailFor,
  newEmail,
  randomIp,
  staffPassword,
  test,
} from "../support/e2e";

const playground = "/design-system/services";
const uploaderReady = (page: Page) =>
  expect(page.getByRole("button", { name: "选择文件" }).first()).toBeEnabled();
const loginToPlayground = async (page: Page, email = newEmail("files")) => {
  await customerLogin(page, email);
  await expect(page).toHaveURL("/portal");
  await page.goto(playground);
  await uploaderReady(page);
  return email;
};

const MB = 1024 * 1024;
const picker = (page: Page) => page.getByLabel("选择要上传的文件").first();
const row = (page: Page, name: string) =>
  page.getByRole("list", { name: "上传列表" }).getByRole("listitem").filter({ hasText: name });

/** 选择文件，返回服务端分配的编号和存储路径 */
async function pick(page: Page, path: string) {
  const created = page.waitForResponse(
    (response) => response.url().endsWith("/api/uploads") && response.request().method() === "POST",
  );
  await picker(page).setInputFiles(path);
  const { data } = (await (await created).json()) as {
    data: { fileId: string; target: { key: string } | null };
  };
  return { fileId: data.fileId, key: data.target?.key };
}
const partsOf = async (key: string): Promise<number[]> =>
  (await fetch(`${helper}/parts?key=${encodeURIComponent(key)}`)).json();

async function percentOf(page: Page, name: string): Promise<number> {
  const bar = row(page, name).getByRole("progressbar");
  return Number(await bar.getAttribute("aria-valuenow"));
}

/** 64 MB 的压缩包，按 5 MB 分块共 13 块 */
async function largeFile(path: string): Promise<Buffer> {
  const body = Buffer.concat([samples.zip!, randomBytes(64 * MB)]);
  await writeFile(path, body);
  return body;
}

test.describe("上传与下载", () => {
  test("上传图片：有进度和缩略图，按中文原名下载，别的客户打不开", async ({ page, browser }) => {
    await loginToPlayground(page);
    const name = "酒店外立面 现状照片（1）.jpg";
    const body = await photo();
    const created = page.waitForResponse(
      (response) => response.url().endsWith("/api/uploads") && response.request().method() === "POST",
    );
    await picker(page).setInputFiles([
      { name, mimeType: "image/jpeg", buffer: body },
      { name: "伪装.jpg", mimeType: "image/jpeg", buffer: executable },
      { name: "病毒.exe", mimeType: "application/octet-stream", buffer: executable },
    ]);
    await created;
    await expect(row(page, "病毒.exe")).toContainText("不支持这种格式");
    await expect(row(page, name)).toContainText("已完成", { timeout: 20_000 });
    await expect(row(page, "伪装.jpg")).toContainText("不能使用这个文件", { timeout: 20_000 });
    const thumbnail = row(page, name).locator("img");
    await expect
      .poll(() => thumbnail.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
    await expectAccessible(page);

    const link = row(page, name).getByRole("link", { name: "下载" });
    const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
    expect(download.suggestedFilename()).toBe(name);
    expect((await readFile(await download.path())).equals(body)).toBe(true);

    const other = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
    const stranger = await other.newPage();
    await customerLogin(stranger, newEmail("stranger"));
    await expect(stranger).toHaveURL("/portal");
    const response = await other.request.get((await link.getAttribute("href"))!, { maxRedirects: 0 });
    expect(response.status()).toBe(404);
    expect(await response.text()).toContain("没有找到");
    await other.close();
  });

  test("断网后自动续传，暂停后可以继续，已传的部分不重传", async ({ page, context }, info) => {
    await loginToPlayground(page);
    const path = info.outputPath("大文件.zip");
    const body = await largeFile(path);
    // 浏览器已经收到回执的分块
    const confirmed = new Set<number>();
    page.on("requestfinished", async (request) => {
      const part = new URL(request.url()).searchParams.get("partNumber");
      if (part && request.method() === "PUT" && (await request.response())?.ok()) confirmed.add(Number(part));
    });
    const { key } = await pick(page, path);
    const item = row(page, "大文件.zip");
    await expect.poll(() => percentOf(page, "大文件.zip"), { intervals: [100] }).toBeGreaterThan(20);

    const done = [...confirmed];
    expect(done.length).toBeGreaterThan(0);
    await context.setOffline(true);
    await expect(item).toContainText("网络中断", { timeout: 20_000 });
    const received = await partsOf(key!);
    expect(received).toEqual(expect.arrayContaining(done));
    await context.setOffline(false);
    await expect(item).toContainText("正在上传", { timeout: 20_000 });

    await item.getByRole("button", { name: "暂停" }).click();
    await expect(item).toContainText("已暂停");
    await item.getByRole("button", { name: "继续" }).click();
    await expect(item).toContainText("已完成", { timeout: 60_000 });

    const parts = await partsOf(key!);
    expect([...new Set(parts)].sort((a, b) => a - b)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    // 断网前传完的分块，恢复后没有再传
    const timesOf = (part: number) => parts.filter((number) => number === part).length;
    for (const part of done) expect(timesOf(part), `第 ${part} 块`).toBe(1);
    // 断网那一刻正在传的几块，即使服务器随后收完了，任务已经停下，恢复后会再传一次
    const resent = received.filter((part) => timesOf(part) > 1);
    expect(resent.length).toBeLessThanOrEqual(uploadPolicy.parallelChunks);

    const link = item.getByRole("link", { name: "下载" });
    const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
    expect((await readFile(await download.path())).equals(body)).toBe(true);
  });

  test("刷新页面后重选同一文件，接着上次的进度", async ({ page }, info) => {
    await loginToPlayground(page);
    const path = info.outputPath("刷新续传.zip");
    await largeFile(path);
    const first = await pick(page, path);
    await expect.poll(() => percentOf(page, "刷新续传.zip"), { intervals: [100] }).toBeGreaterThan(20);
    // 没传完时离开会提醒，这里选择离开
    page.once("dialog", (dialog) => void dialog.accept());
    await page.reload();
    await uploaderReady(page);
    const before = await partsOf(first.key!);
    expect(before.length).toBeGreaterThan(0);

    const second = await pick(page, path);
    expect(second).toEqual(first);
    await expect(row(page, "刷新续传.zip")).toContainText("已完成", { timeout: 60_000 });
    const parts = await partsOf(first.key!);
    expect(new Set(parts).size).toBe(13);
    for (const part of before) expect(parts.filter((number) => number === part)).toHaveLength(1);
  });

  test("文件传完后通知网站失败，会自动重试，不会卡住或重传", async ({ page }, info) => {
    await loginToPlayground(page);
    let failures = 0;
    await page.route("**/api/uploads/*/complete", async (route) => {
      failures += 1;
      if (failures <= 2) return route.abort("connectionreset");
      return route.continue();
    });
    const path = info.outputPath("通知失败.zip");
    await writeFile(path, Buffer.concat([samples.zip!, randomBytes(24 * MB)]));
    const { key } = await pick(page, path);
    await expect(row(page, "通知失败.zip")).toContainText("已完成", { timeout: 25_000 });
    expect(failures).toBe(3);
    expect((await partsOf(key!)).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  test("微信内置浏览器里点下载，提示去浏览器打开", async ({ browser }) => {
    const context = await browser.newContext({
      userAgent: "Mozilla/5.0 (Linux; Android 14) MicroMessenger/8.0.50",
      extraHTTPHeaders: { "x-real-ip": randomIp() },
    });
    const page = await context.newPage();
    await loginToPlayground(page);
    await picker(page).setInputFiles({
      name: "任务书.pdf",
      mimeType: "application/pdf",
      buffer: samples.pdf!,
    });
    const item = row(page, "任务书.pdf");
    await expect(item).toContainText("已完成", { timeout: 20_000 });
    await item.getByRole("link", { name: "下载" }).click();
    await expect(page.getByRole("dialog", { name: "请在浏览器中打开" })).toBeVisible();
    await expect(page).toHaveURL(playground);
    await context.close();
  });
});

test.describe("后台与消息", () => {
  test("管理员上传素材、查看列表并删除；失败的通知可以重发", async ({ page }) => {
    test.setTimeout(60_000);
    await adminLogin(page, await createUser("admin", "负责人"));
    await page.goto("/admin/files");
    await uploaderReady(page);
    const name = `夜景效果图-${Date.now()}.jpg`;
    await picker(page).setInputFiles({ name, mimeType: "image/jpeg", buffer: await photo(2000, 1200) });
    await expect(row(page, name)).toContainText("已完成", { timeout: 20_000 });
    const listed = page.getByRole("row").filter({ hasText: name });
    await expect(listed).toContainText("可用");
    await expect(listed).toContainText("作品素材");
    await expect
      .poll(() => listed.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(480);
    await expectAccessible(page);
    await listed.getByRole("button", { name: "删除" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "删除文件" }).click();
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(listed).toHaveCount(0);

    const email = newEmail("unreachable");
    await fetch(`${helper}/failed-delivery?to=${encodeURIComponent(email)}`);
    await page.goto("/admin/jobs");
    await expect(page.getByRole("region", { name: "失败的任务" })).toContainText("通知投递");
    const delivery = page
      .getByRole("region", { name: "投递列表" })
      .getByRole("row")
      .filter({ hasText: email });
    await expect(delivery).toContainText("收件服务器拒收");
    await expectAccessible(page);
    await delivery.getByRole("button", { name: "重发" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "重新发送" }).click();
    expect((await mailFor(email)).text).toContain("BJ20270101-009");
    await page.reload();
    await expect(page.getByText(email)).toHaveCount(0);
  });

  test("客户在消息页看到通知并标为已读；设计师打不开文件和任务页", async ({ page, browser }) => {
    const email = await loginToPlayground(page);
    await page.getByRole("button", { name: "给自己发一条通知" }).click();
    await expect(page.getByText("已提交，站内和邮件各一份")).toBeVisible();
    await page.getByRole("link", { name: "查看站内通知" }).click();
    await expect(page.getByRole("heading", { name: "消息" })).toBeVisible();
    await expect(page.getByText("1 条未读")).toBeVisible();
    await expect.poll(async () => (await mailFor(email)).subject).toContain("报价");
    await expectAccessible(page);
    await page.getByRole("button", { name: "标为已读" }).last().click();
    await expect(page.getByText("没有未读消息")).toBeVisible();

    const other = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": randomIp() } });
    const designer = await other.newPage();
    await staffPassword(designer, await createUser("designer"));
    await expect(designer.getByRole("heading", { name: "工作台" })).toBeVisible();
    for (const path of ["/admin/files", "/admin/jobs"]) {
      await designer.goto(path);
      await expect(designer.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
    }
    await other.close();
  });
});
