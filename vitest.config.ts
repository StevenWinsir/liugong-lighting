import { defineConfig } from "vitest/config";

const alias = { "@": new URL("./src", import.meta.url).pathname };

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          setupFiles: ["tests/support/integration-env.ts"],
          globalSetup: ["tests/support/integration-setup.ts"],
          // 共用一个测试库，按文件依次执行
          fileParallelism: false,
        },
      },
    ],
  },
});
