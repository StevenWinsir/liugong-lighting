import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const base = {
  APP_BASE_URL: "https://example.com",
  LOG_LEVEL: "fatal",
  DATABASE_URL: "postgresql://app:pw@127.0.0.1:5432/app",
  NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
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
