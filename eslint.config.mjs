import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import boundaries from "eslint-plugin-boundaries";

const ENV_MESSAGE = "不能直接读取环境变量，请从 @/config/env 导入（handoff 5.2）。";

/** 允许的依赖方向，只能自上而下（handoff 4.2）。未列出的一律禁止。 */
const allowed = {
  app: ["app", "components", "modules", "server", "config"],
  components: ["components", "config"],
  modules: ["modules", "server", "db", "config"],
  server: ["server", "db", "config"],
  worker: ["worker", "modules", "server", "config"],
  db: ["db", "config"],
  config: ["config"],
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "dist/**", "coverage/**", "playwright-report/**", "next-env.d.ts"]),
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "no-restricted-properties": [
        "error",
        { object: "process", property: "env", message: ENV_MESSAGE },
        { object: "globalThis", property: "process", message: ENV_MESSAGE },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "process", message: ENV_MESSAGE },
            { name: "node:process", message: ENV_MESSAGE },
          ],
        },
      ],
    },
  },
  {
    // 唯一允许读取环境变量的文件
    files: ["src/config/env.ts"],
    rules: { "no-restricted-properties": "off" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { boundaries },
    settings: {
      "import/resolver": { typescript: { project: "./tsconfig.json" } },
      "boundaries/include": ["src/**/*"],
      "boundaries/elements": [
        { type: "modules", pattern: "src/modules/*", capture: ["module"] },
        ...["app", "components", "server", "worker", "db", "config"].map((type) => ({
          type,
          pattern: `src/${type}`,
        })),
      ],
    },
    rules: {
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: [
            ...Object.entries(allowed).map(([from, types]) => ({
              from: { element: { type: from } },
              allow: { to: { element: { types } } },
            })),
            {
              // 模块只能通过公开入口调用：index 供服务端，client 供浏览器（handoff 4.3）
              disallow: {
                to: { element: { type: "modules", fileInternalPath: "!{index,client}.{ts,tsx}" } },
              },
              message: "只能引用业务模块的 index 或 client 入口，不能引用内部文件。",
            },
            {
              from: { element: { type: "app" } },
              disallow: { to: { element: { type: "server", fileInternalPath: "db.ts" } } },
              message: "页面层不能直接连接数据库，请调用业务模块。",
            },
          ],
        },
      ],
    },
  },
]);
