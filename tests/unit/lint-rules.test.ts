import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

/** 证明 5.2、4.2 的约束由代码检查强制执行（R1-T5），防止规则被无意改坏。 */
describe("代码检查规则", () => {
  let eslint: ESLint;
  beforeAll(() => {
    eslint = new ESLint();
  });

  async function rulesHit(filePath: string, code: string): Promise<(string | null)[]> {
    const [result] = await eslint.lintText(code, { filePath });
    return result!.messages.map((message) => message.ruleId);
  }

  it.each([
    ["process.env.X", "export const x = process.env.X;"],
    ["解构", "export const { env } = process;"],
    ["导入 node:process", 'import { env } from "node:process";\nexport const x = env.X;'],
  ])("业务代码直接读取环境变量会报错：%s", async (_name, code) => {
    const hit = await rulesHit("src/modules/content/site-settings.ts", code);
    expect(hit.some((rule) => rule?.startsWith("no-restricted"))).toBe(true);
  });

  it.each([
    ["业务层引用页面层", "src/modules/content/index.ts", "@/app/not-found"],
    ["基础设施层引用业务层", "src/server/db.ts", "@/modules/content"],
    ["配置层引用基础设施层", "src/config/site.ts", "@/server/logger"],
    ["相对路径同样拦截", "src/server/db.ts", "../modules/content"],
    ["组件访问数据库", "src/components/error-notice.tsx", "@/server/db"],
    ["页面层直接引用表结构", "src/app/not-found.tsx", "@/db/schema"],
    ["页面层直接连接数据库", "src/app/not-found.tsx", "@/server/db"],
    ["绕过业务模块的公开入口", "src/app/not-found.tsx", "@/modules/content/site-settings"],
  ])("反向或越层引用会报错：%s", async (_name, filePath, target) => {
    const hit = await rulesHit(filePath, `import * as target from "${target}";\nexport { target };`);
    expect(hit).toContain("boundaries/dependencies");
  });

  it("允许的方向不报错", async () => {
    const code = 'import * as target from "@/modules/content";\nexport { target };';
    expect(await rulesHit("src/app/not-found.tsx", code)).toEqual([]);
  });
}, 30_000);
