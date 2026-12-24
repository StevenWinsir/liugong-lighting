import { defineConfig, devices } from "@playwright/test";
import { testEnv, testHelperPort } from "./tests/support/env";

const baseURL = "http://127.0.0.1:52888";

/** 这两项沿用构建时的值 */
const fromBuild = ["DATABASE_URL", "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY"];
/** 邮件、COS、企业微信都换成测试用的替身 */
const env = {
  ...Object.fromEntries(Object.entries(testEnv).filter(([name]) => !fromBuild.includes(name))),
  APP_BASE_URL: baseURL,
  INTERNAL_API_URL: baseURL,
  MAIL_BACKUP_URL: "",
  WECOM_OPS_WEBHOOK_URL: "",
};

const siteWide = "**/*-changes.spec.ts";

/** 对生产构建结果测试，先执行 npm run build。桌面和手机尺寸各跑一次（handoff 17.1）。 */
export default defineConfig({
  testDir: "tests/e2e",
  // 构建时数据库还没有作品，开始前让网站刷新一次缓存
  globalSetup: "./tests/support/e2e-setup.ts",
  forbidOnly: true,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", testIgnore: siteWide, use: { ...devices["Desktop Chrome"] } },
    // 权限用例只看能不能打开，与屏幕大小无关，只在桌面跑一次
    { name: "mobile", testIgnore: [siteWide, "**/access.spec.ts"], use: { ...devices["Pixel 7"] } },
    // 会改变全站内容的用例，等其他用例都结束后再逐个执行
    {
      name: "content-changes",
      testMatch: siteWide,
      dependencies: ["desktop", "mobile"],
      workers: 1,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "node --env-file-if-exists=.env.local --import tsx tests/support/e2e-helper.ts",
      url: `http://127.0.0.1:${testHelperPort}`,
      reuseExistingServer: false,
      // 要录入六套演示作品并生成全部图片尺寸
      timeout: 180_000,
      env,
    },
    { command: "npm run start", url: `${baseURL}/api/health/live`, reuseExistingServer: false, env },
    // Worker 不监听端口，以启动日志为准
    { command: "npm run worker", wait: { stdout: /进程启动/ }, env },
  ],
});
