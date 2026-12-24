import { absoluteTerms, deliveredTerms, sampleTerms } from "../../src/config/wording";
import { expect, expectAccessible, imageOrigin, loadWholePage, test } from "../support/e2e";

const hotel = "/works/waterfront-resort-hotel";

test("E1 访客看首页、看作品、进入提交需求（R5-T11）", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("建筑泛光照明设计");
  await page.getByRole("link", { name: "看作品" }).click();
  await expect(page.getByRole("heading", { name: "作品展示" })).toBeInViewport();
  await page.getByRole("link", { name: "查看全部作品" }).click();
  await expect(page).toHaveURL("/works");
  await page.getByRole("navigation", { name: "建筑类型" }).getByRole("link", { name: "桥梁" }).click();
  await expect(page).toHaveURL("/works?building=bridge");
  await page.getByRole("link", { name: "城市景观桥" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "城市景观桥" })).toBeVisible();
  const action = page.getByRole("region", { name: "按这个标准为我的项目报价" });
  await action.getByRole("link", { name: "提交需求" }).click();
  await expect(page).toHaveURL("/inquiry?building=bridge");
  await expect(page.getByRole("heading", { level: 1, name: "提交需求" })).toBeVisible();
  await expect(page.getByText("建筑类型：桥梁")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: /电话 400-000-0000/ })).toBeVisible();
});

test("首页 8 个区块齐全，内容来自数据库（R5-01）", async ({ page }) => {
  await page.goto("/");
  for (const name of ["承办业务", "交付成果", "作品展示", "合作流程", "常见问题", "说说您的项目"]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  const works = page.getByRole("region", { name: "作品展示" });
  await expect(works.getByRole("article")).toHaveCount(6);
  await expect(works.getByRole("slider")).toHaveCount(1);
  await expect(page.getByRole("region", { name: "承办业务" }).getByRole("listitem").filter({ has: page.getByRole("heading") })).toHaveCount(4);
  const drawings = page.getByRole("region", { name: "交付成果" });
  for (const name of ["效果图", "模型", "灯具布置图", "节点大样", "配电与控制图", "照度计算"]) {
    await drawings.getByRole("tab", { name }).click();
    const image = drawings.getByRole("tabpanel", { name }).getByRole("img");
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  }
});

test("R5-T2 首页、列表、卡片、分享图没有作品性质标注和虚构业绩", async ({ page }) => {
  for (const path of ["/", "/works", "/works?building=hotel"]) {
    await page.goto(path);
    const text = await page.evaluate(() =>
      [
        document.title,
        document.body.innerText,
        ...[...document.images].map((image) => image.alt),
        ...[...document.querySelectorAll("meta[content]")].map((meta) => meta.getAttribute("content")),
      ].join("\n"),
    );
    expect(sampleTerms.exec(text)?.[0], path).toBeUndefined();
    expect(deliveredTerms.exec(text)?.[0], path).toBeUndefined();
    expect(text, path).not.toMatch(/设计作品|真实项目/);
  }
  await page.goto(hotel);
  const share = await page.locator('meta[property^="og:"], meta[name^="twitter:"]').evaluateAll((all) =>
    all.map((meta) => meta.getAttribute("content")).join("\n"),
  );
  expect(share).toContain(imageOrigin);
  expect(share).not.toMatch(/设计作品|真实项目|示例|示意|已交付/);
});

test("作品类型只在详情页参数表出现一次，样式与其他项相同（R5-05）", async ({ page }) => {
  await page.goto(hotel);
  const facts = page.getByRole("region", { name: "作品参数" });
  await expect(page.getByText("设计作品", { exact: true })).toHaveCount(1);
  const styles = await facts.locator("dd").evaluateAll((all) =>
    all.map((el) => {
      const { color, fontSize, fontWeight } = getComputedStyle(el);
      return [color, fontSize, fontWeight].join();
    }),
  );
  expect(new Set(styles).size).toBe(1);
  await expect(facts).toContainText("作品类型设计作品");
  await expect(facts.getByText(/^(地点|年份|客户)$/)).toHaveCount(0);
});

test("详情页各区域齐全，图纸旁有版权声明（handoff 9.8）", async ({ page }) => {
  await page.goto(hotel);
  for (const name of ["日夜对比", "设计说明", "成果图集", "成果清单"]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  const gallery = page.getByRole("region", { name: "成果图集" });
  await expect(gallery.getByRole("tab")).toHaveText([
    "效果图",
    "模型",
    "灯具布置图",
    "节点大样",
    "配电与控制图",
    "照度计算",
  ]);
  await gallery.getByRole("tab", { name: "灯具布置图" }).click();
  await expect(gallery.getByText("版权所有，仅供展示，未经授权不得用于施工")).toBeVisible();
  // 页面上没有源文件、方案册和原图的下载入口
  expect(await page.content()).not.toMatch(/\.(dwg|dxf|pdf|zip)\b/i);
});

test("筛选条件写入网址，可以组合；没有结果时给出出路（R5-03）", async ({ page }) => {
  await page.goto("/works");
  await expect(page.getByRole("article")).toHaveCount(6);
  await page.getByRole("navigation", { name: "建筑类型" }).getByRole("link", { name: "酒店" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("navigation", { name: "成果类型" }).getByRole("link", { name: "节点大样" }).click();
  await expect(page).toHaveURL("/works?building=hotel&deliverable=detail");
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "建筑类型" }).locator('[aria-current="true"]')).toHaveText("酒店");
  await page.goto("/works?building=nothing&page=abc");
  await expect(page.getByRole("article")).toHaveCount(6);
  await page.goto("/works?page=5");
  await expect(page.getByText("没有符合条件的作品")).toBeVisible();
});

test("服务详情写清适用情况、交付内容、所需资料和周期（R5-02）", async ({ page }) => {
  await page.goto("/services");
  await page.getByRole("link", { name: "施工图深化" }).click();
  await expect(page).toHaveURL("/services/construction-drawing");
  for (const name of ["您会拿到", "适合这些情况", "需要您准备的资料", "需要多长时间"]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
});

test("不存在的作品和服务返回 404 并显示中文说明", async ({ page }) => {
  for (const path of ["/works/no-such-work", "/services/no-such-service", "/works/__none__"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
  }
});

test.describe("图片查看器（R5-04）", () => {
  test("键盘、滚轮、双击和按钮都能缩放，关闭后焦点回到原处", async ({ page, isMobile }) => {
    test.skip(isMobile, "鼠标和键盘操作");
    await page.goto(hotel);
    await page.getByRole("tab", { name: "节点大样" }).click();
    const opener = page.getByRole("button", { name: /放大查看ZM-401/ });
    await opener.focus();
    await page.keyboard.press("Enter");
    const viewer = page.getByRole("dialog", { name: /ZM-401/ });
    const stage = viewer.locator("[data-viewer-stage]");
    const scale = async () => Number(await stage.getAttribute("data-scale"));
    await expect(viewer.getByRole("img")).toBeVisible();
    await expect(viewer).toContainText("未经授权不得用于施工");

    await page.keyboard.press("+");
    await expect.poll(scale).toBeGreaterThan(1.5);
    const image = viewer.getByRole("img");
    const left = (await image.boundingBox())!.x;
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await image.boundingBox())!.x).toBeLessThan(left);
    await page.keyboard.press("0");
    await expect.poll(scale).toBe(1);

    const box = (await stage.boundingBox())!;
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(center.x, center.y);
    await page.mouse.wheel(0, -300);
    await expect.poll(scale).toBeGreaterThan(1.2);
    const before = (await image.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(center.x - 60, center.y - 40, { steps: 5 });
    await page.mouse.up();
    expect((await image.boundingBox())!.y).toBeLessThan(before.y);
    await page.mouse.dblclick(center.x, center.y);
    await expect.poll(scale).toBe(1);
    await viewer.getByRole("button", { name: "放大", exact: true }).click();
    await expect.poll(scale).toBeGreaterThan(1.5);

    await viewer.getByRole("button", { name: "全屏" }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
    await viewer.getByRole("button", { name: "关闭" }).click();
    await expect(viewer).toBeHidden();
    await expect(opener).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(false);
  });

  test("手机双指放大后换用高清图，双击还原；通过无障碍检查", async ({ page, isMobile }) => {
    test.skip(!isMobile, "触屏操作");
    // 淡入动画没播完时颜色还是半透明的，会被误判为对比度不足
    await page.emulateMedia({ reducedMotion: "reduce" });
    const loaded: string[] = [];
    page.on("response", (response) => loaded.push(response.url()));
    await page.goto(hotel);
    await page.getByRole("tab", { name: "灯具布置图" }).click();
    await page.getByRole("button", { name: /放大查看ZM-201/ }).click();
    const stage = page.locator("[data-viewer-stage]");
    await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
    await expectAccessible(page);

    const box = (await stage.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const client = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", gap: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x: x - gap, y, id: 0 }, { x: x + gap, y, id: 1 }],
      });
    for (let round = 0; round < 2; round++) {
      await touch("touchStart", 20);
      for (let gap = 28; gap <= 120; gap += 8) await touch("touchMove", gap);
      await touch("touchEnd", 0);
    }
    await expect.poll(async () => Number(await stage.getAttribute("data-scale"))).toBeGreaterThan(8);
    await expect.poll(() => loaded.some((url) => url.endsWith("4800.webp"))).toBe(true);
    // 页面本身没有跟着缩放
    expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
    await stage.tap();
    await stage.tap();
    await expect.poll(async () => Number(await stage.getAttribute("data-scale"))).toBe(1);
  });
});

test.describe("搜索收录（R5-T7）", () => {
  test("站点地图列出全部公开页面，每页有独立的标题、描述、分享图、规范网址和结构化数据", async ({ page, request, baseURL }) => {
    test.slow();
    const xml = await (await request.get("/sitemap.xml")).text();
    const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => new URL(url!).pathname);
    expect(paths).toHaveLength(8 + 4 + 6);
    expect(paths.some((path) => /portal|admin|login|staff|api|design-system|success/.test(path))).toBe(false);

    const titles = new Set<string>();
    const descriptions = new Set<string>();
    const shareImages = new Set<string>();
    for (const path of paths) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      const meta = await page.evaluate(() => {
        const read = (selector: string, name = "content") =>
          document.querySelector(selector)?.getAttribute(name) ?? "";
        return {
          title: document.title,
          description: read('meta[name="description"]'),
          canonical: read('link[rel="canonical"]', "href"),
          image: read('meta[property="og:image"]'),
          shareTitle: read('meta[property="og:title"]'),
          robots: read('meta[name="robots"]'),
          data: [...document.querySelectorAll('script[type="application/ld+json"]')].map((el) => el.textContent!),
          text: document.body.innerText,
        };
      });
      expect(new URL(meta.canonical).pathname, path).toBe(path);
      expect(meta.description.length, path).toBeGreaterThan(15);
      expect(meta.shareTitle, path).not.toBe("");
      expect(meta.robots, path).not.toContain("noindex");
      const image = new URL(meta.image);
      const imageUrl = image.origin === imageOrigin ? image.href : `${baseURL}${image.pathname}${image.search}`;
      expect((await request.get(imageUrl)).status(), `${path} 的分享图`).toBe(200);
      const types = meta.data.map((json) => JSON.parse(json)["@type"]);
      expect(types.length, path).toBeGreaterThan(0);
      if (/^\/works\/./.test(path)) expect(types).toContain("CreativeWork");
      if (/^\/services\/./.test(path)) expect(types).toContain("Service");
      if (path === "/process") expect(types).toContain("FAQPage");
      // R5-T8：全站用词
      const text = [meta.text, meta.title, meta.description, ...meta.data].join("\n");
      expect(absoluteTerms.exec(text)?.[0], `${path} 的用词`).toBeUndefined();
      titles.add(meta.title);
      descriptions.add(meta.description);
      if (!/^\/services\/./.test(path)) shareImages.add(image.pathname);
    }
    expect(titles.size).toBe(paths.length);
    expect(descriptions.size).toBe(paths.length);
    // 四个服务详情页共用“承办业务”的分享图，其余每页一张
    expect(shareImages.size).toBe(paths.length - 4);
  });

  test("正文在首次响应里就有，不依赖脚本", async ({ request }) => {
    for (const [path, text] of [
      ["/", "滨水度假酒店"],
      ["/works?building=bridge", "城市景观桥"],
      [hotel, "客房侧灯具加装遮光件"],
      ["/services/modeling", "只有图纸或照片，需要先还原建筑"],
    ] as const) {
      expect(await (await request.get(path)).text(), path).toContain(text);
    }
  });

  test("登录页和提交成功页不收录；非正式环境全站禁止抓取", async ({ page, request }) => {
    for (const path of ["/login", "/staff/login", "/inquiry/success", "/design-system"]) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]').first(), path).toHaveAttribute("content", /noindex/);
    }
    expect(await (await request.get("/robots.txt")).text()).toMatch(/User-Agent: \*\s+Disallow: \/\s*$/);
  });
});

test("R5-T1 首屏图片体积和布局偏移达标，其余图片延迟加载", async ({ page, isMobile }) => {
  const images: { url: string; size: number }[] = [];
  page.on("response", async (response) => {
    if (response.url().startsWith(imageOrigin)) {
      images.push({ url: response.url(), size: (await response.body()).length });
    }
  });
  await page.addInitScript(() => {
    const state = window as unknown as { shift: number };
    state.shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) state.shift += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/");
  const hero = page.locator("main img").first();
  await expect(hero).toHaveAttribute("fetchpriority", "high");
  const heroUrl = await hero.evaluate((img: HTMLImageElement) => img.decode().then(() => img.currentSrc));
  const limit = (isMobile ? 200 : 400) * 1024;
  await expect.poll(() => images.find(({ url }) => url === heroUrl)?.size).toBeGreaterThan(0);
  expect(images.find(({ url }) => url === heroUrl)!.size).toBeLessThanOrEqual(limit);
  expect(heroUrl).toMatch(/\.avif$/);
  await expect(page.locator('main img[loading="lazy"]').first()).toBeAttached();
  expect(await page.locator('main img:not([loading="lazy"])').count()).toBe(1);
  await loadWholePage(page);
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThanOrEqual(0.1);
});

test("登录前要主动勾选同意，默认不勾；协议页可以打开（R5-07）", async ({ page }) => {
  await page.goto("/login");
  const consent = page.getByRole("checkbox", { name: /同意/ });
  await expect(consent).not.toBeChecked();
  await page.getByLabel("邮箱").fill("consent@example.com");
  await page.getByRole("button", { name: "获取验证码" }).click();
  await expect(page.getByText("请先阅读并勾选同意")).toBeVisible();
  await expect(consent).toBeFocused();
  for (const [name, path] of [["《隐私政策》", "/privacy"], ["《用户协议》", "/terms"]] as const) {
    await expect(page.getByRole("link", { name })).toHaveAttribute("href", path);
  }
  await page.goto("/terms");
  await expect(page.getByText("这是草稿，尚未生效")).toBeVisible();
});
