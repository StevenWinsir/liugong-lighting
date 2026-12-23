import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const pages = ["/", "/design-system", "/design-system/portal", "/design-system/admin"];

/** 滚动到底，触发延迟加载的图片。 */
async function loadWholePage(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState("networkidle");
}

test.describe("R2-T2 响应式", () => {
  for (const width of [360, 768, 1024, 1440]) {
    test(`${width} 宽度下无横向滚动、重叠和截断`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of pages) {
        await page.goto(path);
        const problems = await page.evaluate(() => {
          const found: string[] = [];
          const name = (el: Element) => `${el.tagName} ${el.textContent?.trim().slice(0, 20)}`;
          if (document.documentElement.scrollWidth > window.innerWidth) found.push("页面横向滚动");

          const inScroller = (el: Element) => {
            for (let p = el.parentElement; p; p = p.parentElement) {
              if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true;
            }
            return false;
          };
          const controls: Element[] = [];
          for (const el of document.querySelectorAll("body *")) {
            const box = el.getBoundingClientRect();
            if (!box.width || !box.height || el.closest(".sr-only, nextjs-portal")) continue;
            const hasText = [...el.childNodes].some(
              (n) => n.nodeType === 3 && n.textContent?.trim(),
            );
            if (
              hasText &&
              !inScroller(el) &&
              (box.right > window.innerWidth + 1 || box.left < -1)
            ) {
              found.push(`超出屏幕：${name(el)}`);
            }
            const clips = getComputedStyle(el).overflowX !== "visible";
            if (hasText && clips && !inScroller(el) && el.scrollWidth > el.clientWidth + 1) {
              found.push(`文字被截断：${name(el)}`);
            }
            if (el.matches("header a, header button, main button, footer a") && !inScroller(el)) {
              controls.push(el);
            }
          }
          controls.forEach((a, i) => {
            const x = a.getBoundingClientRect();
            for (const b of controls.slice(i + 1)) {
              const y = b.getBoundingClientRect();
              const overlaps =
                x.left < y.right - 1 &&
                y.left < x.right - 1 &&
                x.top < y.bottom - 1 &&
                y.top < x.bottom - 1;
              const fixed = a.closest("header, aside") !== b.closest("header, aside");
              if (overlaps && !fixed && !a.contains(b))
                found.push(`重叠：${name(a)} 与 ${name(b)}`);
            }
          });
          return found;
        });
        expect(problems, path).toEqual([]);
      }
    });
  }
});

test.describe("R2-T3 键盘操作", () => {
  test("展示页全部可操作元素都能用 Tab 到达，且焦点可见", async ({ page }) => {
    await page.goto("/design-system");
    const total = await page.evaluate(() => {
      const all = [
        ...document.querySelectorAll<HTMLElement>(
          "a[href], button, input, select, textarea, [tabindex]",
        ),
      ].filter(
        (el) =>
          el.tabIndex >= 0 &&
          !el.matches(":disabled, [aria-hidden=true], [role=tablist], [role=radiogroup]") &&
          el.checkVisibility(),
      );
      all.forEach((el, i) => el.setAttribute("data-stop", String(i)));
      return all.length;
    });
    expect(total).toBeGreaterThan(50);

    const visited = new Set<string>();
    const invisible: string[] = [];
    // 日期输入框内部有多个停留点，留出余量
    for (let i = 0; i < total + 40 && visited.size < total; i++) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(() => {
        const el = document.activeElement!;
        const shown = [el, ...el.querySelectorAll("*")].some((node) => {
          const style = getComputedStyle(node);
          return style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2;
        });
        return { id: el.getAttribute("data-stop"), shown, html: el.outerHTML.slice(0, 120) };
      });
      if (stop.id === null) continue;
      visited.add(stop.id);
      if (!stop.shown) invisible.push(stop.html);
    }
    expect(invisible).toEqual([]);
    expect(visited.size).toBe(total);
  });

  test("各类组件的键盘操作有效", async ({ page }) => {
    await page.goto("/design-system");
    const { keyboard } = page;

    const slider = page.getByRole("slider");
    await slider.focus();
    await keyboard.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuenow", "55");
    await keyboard.press("Home");
    await expect(slider).toHaveAttribute("aria-valuenow", "0");

    await page.getByRole("tab", { name: "图纸" }).focus();
    await keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "记录" })).toHaveAttribute("aria-selected", "true");

    const question = page.getByRole("button", { name: "可展开的问题" });
    await question.focus();
    await keyboard.press("Enter");
    await expect(question).toHaveAttribute("aria-expanded", "true");

    const checkbox = page.getByRole("checkbox", { name: "多选，默认" });
    await checkbox.focus();
    await keyboard.press("Space");
    await expect(checkbox).toBeChecked();

    const toggle = page.getByRole("switch", { name: "开关，关闭" });
    await toggle.focus();
    await keyboard.press("Space");
    await expect(toggle).toBeChecked();

    await page.getByRole("radio", { name: "电话" }).first().focus();
    // 组件以“方向键仍按住”判断是否选中，按键时长要接近真人
    await keyboard.press("ArrowDown", { delay: 60 });
    await expect(page.getByRole("radio", { name: "微信" }).first()).toBeChecked();

    const select = page.getByRole("combobox", { name: "下拉，默认" });
    await select.focus();
    await keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await keyboard.press("ArrowDown");
    await keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeHidden();
    await expect(select).not.toHaveText("请选择");
    await expect(select).toBeFocused();

    for (const name of ["打开对话框", "打开抽屉", "确认弹窗，成功"]) {
      const trigger = page.getByRole("button", { name });
      await trigger.focus();
      await keyboard.press("Enter");
      const dialog = page.getByRole(/确认/.test(name) ? "alertdialog" : "dialog");
      await expect(dialog).toBeVisible();
      await keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    }
  });
});

test.describe("R2-T4 无障碍自动检查", () => {
  for (const path of [...pages, "/no-such-page"]) {
    test(path, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(path);
      await loadWholePage(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
    });
  }

  test("弹窗、抽屉和下拉打开时", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/design-system");
    for (const name of ["打开对话框", "打开抽屉", "确认弹窗，成功"]) {
      await page.getByRole("button", { name }).click();
      const { violations } = await new AxeBuilder({ page })
        .include('[role="dialog"], [role="alertdialog"]')
        .analyze();
      expect(
        violations.map(({ id }) => id),
        name,
      ).toEqual([]);
      await page.keyboard.press("Escape");
    }

    await page.getByRole("combobox").and(page.locator(":enabled")).first().click();
    await expect(page.getByRole("listbox")).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).include('[role="listbox"]').analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
  });
});

test("R2-T6 首页和展示页滚动到底，没有任何外部请求", async ({ page, baseURL }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith(baseURL!) && !/^(data|blob):/.test(url)) external.push(url);
  });
  for (const path of ["/", "/design-system"]) {
    await page.goto(path);
    await loadWholePage(page);
  }
  expect(external).toEqual([]);
});

test("首页在各宽度下始终能看到“提交需求”，窄屏菜单可用", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, 3000));
  await expect(page.getByRole("banner").getByRole("link", { name: "提交需求" })).toBeInViewport();
  await page.getByRole("button", { name: "打开菜单" }).click();
  const menu = page.getByRole("dialog", { name: "菜单" });
  await expect(menu.getByRole("link")).toHaveText(["服务", "作品", "合作流程", "关于", "登录"]);
});

test("首页不出现作品类型标注和未填写的联系方式", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/概念示例|样例|示意|设计作品|真实项目|已交付项目|已竣工|最佳|第一|顶级/);
});

test("手指横向拖动移动滑块，竖向滑动只滚动页面", async ({ page, isMobile }) => {
  test.skip(!isMobile, "只在触屏设备上有意义");
  await page.goto("/");
  const slider = page.getByRole("slider");
  await slider.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const el = document.querySelector('[role="slider"]')!;
    const box = el.getBoundingClientRect();
    window.scrollBy(0, box.top + box.height / 2 - window.innerHeight / 2);
  });
  const box = (await slider.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const client = await page.context().newCDPSession(page);
  const swipe = async (dx: number, dy: number) => {
    const send = (type: "touchStart" | "touchMove" | "touchEnd", step: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd" ? [] : [{ x: x + (dx * step) / 10, y: y + (dy * step) / 10 }],
      });
    await send("touchStart", 0);
    for (let step = 1; step <= 10; step++) await send("touchMove", step);
    await send("touchEnd", 10);
  };

  const before = await page.evaluate(() => window.scrollY);
  await swipe(0, -150);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 50);
  await expect(slider).toHaveAttribute("aria-valuenow", "50");

  // 等上一次滑动的惯性停下，再把滑块移回原处
  let last = -1;
  await expect
    .poll(async () => {
      const previous = last;
      last = await page.evaluate(() => window.scrollY);
      return last - previous;
    })
    .toBe(0);
  await page.evaluate((top) => window.scrollTo(0, top), before);
  await swipe(100, 0);
  await expect
    .poll(async () => Number(await slider.getAttribute("aria-valuenow")))
    .toBeGreaterThan(65);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(5);
});

test("鼠标拖动滑块不会触发作品链接", async ({ page, isMobile }) => {
  test.skip(isMobile, "鼠标操作");
  await page.goto("/");
  const slider = page.getByRole("slider");
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, y, { steps: 5 });
  await page.mouse.up();
  expect(Number(await slider.getAttribute("aria-valuenow"))).toBeGreaterThan(65);
  await expect(page).toHaveURL("/");
});

test("表单出错时保留内容并定位第一个错误，提交中禁用，成功与失败都有反馈", async ({ page }) => {
  await page.goto("/design-system");
  const form = page.getByRole("form", { name: "表单示范" });
  const submit = form.getByRole("button", { name: "提交演示表单" });
  await form.getByLabel("联系人").fill("测试");
  await submit.click();
  await expect(form.getByLabel("邮箱")).toBeFocused();
  await expect(form.getByLabel("联系人")).toHaveValue("测试");
  await expect(form.getByText("请输入正确的邮箱，例如 name@example.com")).toBeVisible();

  await form.getByLabel("邮箱").fill("name@example.com");
  await form.getByRole("combobox").click();
  await page.getByRole("option", { name: "桥梁" }).click();
  await form.getByRole("checkbox").check();
  await form.getByRole("switch", { name: "演示提交失败" }).click();
  await submit.click();
  await expect(form.getByRole("button", { name: "正在提交" })).toBeDisabled();
  await expect(form.getByRole("alert")).toContainText("操作没有成功");
  await expect(form.getByLabel("邮箱")).toHaveValue("name@example.com");

  await form.getByRole("switch", { name: "演示提交失败" }).click();
  await submit.click();
  await expect(form.getByRole("status").filter({ hasText: "提交成功" })).toBeVisible();
});

test("确认弹窗：处理中不能关闭，失败后留在弹窗内", async ({ page }) => {
  await page.goto("/design-system");
  await page.getByRole("button", { name: "确认弹窗，失败" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "作废报价" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toBeHidden();
});

test("后台侧栏可以折叠，窄屏改为抽屉", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/design-system/admin");
  const sidebar = page.getByRole("complementary");
  const wide = (await sidebar.boundingBox())!.width;
  await sidebar.getByRole("button", { name: "收起侧栏" }).click();
  expect((await sidebar.boundingBox())!.width).toBeLessThan(wide / 2);
  await expect(sidebar.getByRole("link", { name: "询单" })).toBeVisible();

  await page.setViewportSize({ width: 360, height: 780 });
  await expect(sidebar).toBeHidden();
  await page.getByRole("button", { name: "打开菜单" }).click();
  await expect(page.getByRole("dialog").getByRole("link", { name: "询单" })).toBeVisible();
});

test("分享图、图标和标题齐全", async ({ page, request }) => {
  await page.goto("/");
  for (const selector of [
    'meta[property="og:image"]',
    'link[rel="apple-touch-icon"]',
    'link[rel="icon"][type="image/svg+xml"]',
  ]) {
    const element = page.locator(selector).first();
    const url = (await element.getAttribute("content")) ?? (await element.getAttribute("href"));
    const { pathname, search } = new URL(url!, page.url());
    expect((await request.get(pathname + search)).status(), selector).toBe(200);
  }
});
