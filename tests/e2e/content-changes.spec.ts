import { changeContent, expect, test } from "../support/e2e";

/** 这些用例会改变全站内容，在其他用例都结束后逐个执行，每个用例结束时恢复。 */
test.describe.configure({ mode: "serial" });

const refreshAll = () => changeContent("refresh", { all: true });
test.afterEach(async () => {
  await changeContent("restore-works");
  await refreshAll();
});

test("R5-T3 加入 1 个、3 个已授权的真实项目，首页标题和分组随之变化", async ({ page }) => {
  await changeContent("add-real-projects", { slugs: ["real-1"] });
  await refreshAll();
  await page.goto("/");
  const works = page.getByRole("region", { name: "作品展示" });
  await expect(works.getByRole("article").first()).toContainText("测试项目 real-1");
  await expect(works.getByRole("article").first()).toContainText("已交付");
  await expect(works.getByText("已交付", { exact: true })).toHaveCount(1);

  await changeContent("add-real-projects", { slugs: ["real-2", "real-3"] });
  await refreshAll();
  await page.reload();
  await expect(page.getByRole("heading", { name: "作品展示" })).toHaveCount(0);
  const delivered = page.getByRole("region", { name: "已交付项目" });
  await expect(delivered.getByRole("article")).toHaveCount(3);
  for (const card of await delivered.getByRole("article").all()) {
    await expect(card).toContainText("测试项目");
  }
  const more = page.getByRole("region", { name: "更多作品" });
  await expect(more.getByRole("article")).toHaveCount(6);
  await expect(more).not.toContainText("已交付");

  await page.goto("/works/real-1");
  await expect(page.getByRole("region", { name: "作品参数" })).toContainText("作品类型真实项目");
});

test("R5-T4 授权过期后，详情页立即打不开，首页和列表在每日任务后消失", async ({ page, request }) => {
  await changeContent("add-real-projects", { slugs: ["real-1"] });
  await refreshAll();
  expect((await request.get("/works/real-1")).status()).toBe(200);
  await changeContent("expire-authorizations", { slugs: ["real-1"] });
  // 没有刷新缓存，详情页已经是 404
  expect((await request.get("/works/real-1")).status()).toBe(404);
  await changeContent("daily-refresh");
  for (const path of ["/", "/works"]) {
    await page.goto(path);
    await expect(page.getByRole("article").first()).toBeVisible();
    await expect(page.getByText("测试项目 real-1")).toHaveCount(0);
  }
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain("real-1");
});

test("R5-T5 改服务项并刷新它的标签，页面立即更新，其他页面的缓存不受影响", async ({ page }) => {
  const work = { slug: "city-landscape-bridge", path: "/works/city-landscape-bridge" };
  const original = "投光表现拱肋结构，栏杆低位照明兼顾人行。";
  // 先都打开一次，确认缓存里是原来的内容
  for (const path of [work.path, "/works", "/", "/services", "/services/modeling"]) {
    await page.goto(path);
  }

  await changeContent("edit-service", { slug: "modeling", summary: "改过的服务说明。" });
  // 作品也改了，但不刷新它的标签：内容没变，说明它的缓存没有被牵连
  await changeContent("edit-work", { slug: work.slug, summary: "改过的作品要点。" });
  await page.goto("/services/modeling");
  await expect(page.getByRole("main")).not.toContainText("改过的服务说明");

  await changeContent("refresh", { tags: ["services"] });
  for (const path of ["/services/modeling", "/services", "/"]) {
    await page.goto(path);
    await expect(page.getByRole("main"), path).toContainText("改过的服务说明");
  }
  for (const path of [work.path, "/works", "/"]) {
    await page.goto(path);
    await expect(page.getByRole("main"), path).toContainText(original);
  }

  await changeContent("refresh", { tags: [`work:${work.slug}`] });
  await page.goto(work.path);
  await expect(page.getByRole("main")).toContainText("改过的作品要点");

  await changeContent("edit-work", { slug: work.slug, summary: original });
  await changeContent("edit-service", {
    slug: "modeling",
    summary: "按图纸和现场照片建立建筑模型，在模型里推敲灯具位置。",
  });
});

test("R5-T6 没有作品时，首页、列表、站点地图都正常，并给出下一步", async ({ page, request }) => {
  await changeContent("hide-all-works");
  await refreshAll();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  for (const path of ["/", "/works"]) {
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page.getByText("作品正在整理")).toBeVisible();
    await expect(page.getByRole("link", { name: "看承办业务" })).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);
  }
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "节点大样" })).toBeVisible();
  await expect(page.locator("main img")).toHaveCount(0);
  expect((await request.get("/works/city-landscape-bridge")).status()).toBe(404);
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain("/works/");
  expect(errors).toEqual([]);
});

test("改过网址标识的作品，旧网址永久跳转到新网址（R5-08）", async ({ page, request }) => {
  await changeContent("rename-work", { from: "city-landscape-bridge", to: "river-arch-bridge" });
  await refreshAll();
  const response = await request.get("/works/city-landscape-bridge", { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(new URL(response.headers().location!, "http://site").pathname).toBe("/works/river-arch-bridge");
  await page.goto("/works/city-landscape-bridge");
  await expect(page.getByRole("heading", { level: 1, name: "城市景观桥" })).toBeVisible();
  await changeContent("rename-work", { from: "river-arch-bridge", to: "city-landscape-bridge" });
});
