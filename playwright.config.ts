import { defineConfig, devices } from "@playwright/test";
import { testEnv, testHelperPort } from "./tests/support/env";

const baseURL = "http://127.0.0.1:52888";

const { BETTER_AUTH_SECRET, MAIL_PRIMARY_URL, MAIL_FROM } = testEnv;
/** 邮件发给测试用的收件服务，其余变量沿用构建时的值 */
const env = {
  APP_ENV: "development",
  APP_BASE_URL: baseURL,
  LOG_LEVEL: "info",
  BETTER_AUTH_SECRET,
  MAIL_PRIMARY_URL,
  MAIL_BACKUP_URL: "",
  MAIL_FROM,
};

/** 对生产构建结果测试，先执行 npm run build。桌面和手机尺寸各跑一次（handoff 17.1）。 */
export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: true,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "node --env-file-if-exists=.env.local --import tsx tests/support/e2e-helper.ts",
      url: `http://127.0.0.1:${testHelperPort}`,
      reuseExistingServer: false,
      env,
    },
    { command: "npm run start", url: `${baseURL}/api/health/live`, reuseExistingServer: false, env },
    // Worker 不监听端口，以启动日志为准
    { command: "npm run worker", wait: { stdout: /进程启动/ }, env },
  ],
});
