import { expect, test } from "@playwright/test";
import { imageOrigin } from "../support/e2e";

test("首页可访问，且不请求任何外部域名", async ({ page, baseURL }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    // 作品图片从 R5 起由公开桶直接提供（handoff 14.3）
    if (![baseURL!, imageOrigin, "data:"].some((prefix) => request.url().startsWith(prefix))) {
      external.push(request.url());
    }
  });
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  expect(response?.headers()["x-request-id"]).toMatch(/^[\w-]{8,64}$/);
  await expect(page).toHaveTitle(/刘工照明工作室/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(external).toEqual([]);
});

test("不存在的地址显示中文 404 页，可以返回首页", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
  await page.getByRole("link", { name: "返回首页" }).click();
  await expect(page).toHaveURL("/");
});

test("存活与就绪检查均正常", async ({ request }) => {
  expect((await request.get("/api/health/live")).status()).toBe(200);
  const ready = await request.get("/api/health/ready");
  expect(await ready.json()).toEqual({ status: "ok", checks: { database: "ok", worker: "ok" } });
});
