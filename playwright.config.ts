import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:52888";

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
    { command: "npm run start", url: `${baseURL}/api/health/live`, reuseExistingServer: false },
    // Worker 不监听端口，以启动日志为准
    { command: "npm run worker", wait: { stdout: /进程启动/ } },
  ],
});
