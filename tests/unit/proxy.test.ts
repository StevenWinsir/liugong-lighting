import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../support/env";

const base = {
  ...testEnv,
  APP_BASE_URL: "https://example.com",
  LOG_LEVEL: "fatal",
  MAIL_PRIMARY_URL: "smtps://user:pw@smtp.example.com:465",
};

async function statusOf(appEnv: string, path: string): Promise<number> {
  vi.stubEnv("APP_ENV", appEnv);
  const { proxy } = await import("@/proxy");
  return proxy(new NextRequest(`https://example.com${path}`)).status;
}

/** R2-07：组件展示页仅非生产环境可访问。 */
describe("组件展示页的访问限制", () => {
  beforeEach(() => {
    // 环境变量只解析一次并缓存，每个用例重新加载模块
    vi.resetModules();
    for (const [name, value] of Object.entries(base)) vi.stubEnv(name, value);
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(["/design-system", "/design-system/portal", "/design-system/admin?section=1"])(
    "生产环境访问 %s 返回 404",
    async (path) => {
      expect(await statusOf("production", path)).toBe(404);
    },
  );

  it.each(["development", "staging"])("%s 环境可以访问", async (appEnv) => {
    expect(await statusOf(appEnv, "/design-system")).toBe(200);
  });

  it("生产环境的其他页面不受影响", async () => {
    expect(await statusOf("production", "/")).toBe(200);
    expect(await statusOf("production", "/design-systems")).toBe(200);
  });
});

/** R3-08：第一道检查，没有登录 Cookie 就跳到对应的登录页，并带上原地址。 */
describe("未登录跳转", () => {
  const cookie = "__Secure-liugong.session_token=abc.def";
  const visit = async (path: string, init: { method?: string; cookie?: string } = {}) => {
    const { proxy } = await import("@/proxy");
    const headers = new Headers(init.cookie ? { cookie: init.cookie } : {});
    return proxy(new NextRequest(`https://example.com${path}`, { method: init.method, headers }));
  };

  beforeEach(() => {
    vi.resetModules();
    for (const [name, value] of Object.entries({ ...base, APP_ENV: "production" })) {
      vi.stubEnv(name, value);
    }
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["/portal/quotes?page=2", "/login?next=%2Fportal%2Fquotes%3Fpage%3D2"],
    ["/admin", "/staff/login?next=%2Fadmin"],
    ["/staff/two-factor", "/staff/login?next=%2Fstaff%2Ftwo-factor"],
  ])("%s 跳到 %s", async (path, target) => {
    const response = await visit(path);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`https://example.com${target}`);
  });

  it.each(["/", "/login", "/staff/login", "/staff/set-password", "/portalx"])(
    "%s 不需要登录",
    async (path) => {
      expect((await visit(path)).status).toBe(200);
    },
  );

  it("打开门户页面时顺延 Cookie 的有效期，后台和提交操作不顺延", async () => {
    const renewed = (await visit("/portal", { cookie })).headers.get("set-cookie");
    expect(renewed).toContain("__Secure-liugong.session_token=abc.def");
    for (const attribute of [/Max-Age=2592000/i, /HttpOnly/i, /Secure/i, /SameSite=lax/i]) {
      expect(renewed).toMatch(attribute);
    }
    expect((await visit("/admin", { cookie })).headers.get("set-cookie")).toBeNull();
    const submitted = await visit("/portal", { cookie, method: "POST" });
    expect(submitted.headers.get("set-cookie")).toBeNull();
  });
});
