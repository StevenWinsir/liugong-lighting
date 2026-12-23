import { build } from "esbuild";

// 依赖不打包，运行时从 node_modules 读取
await build({
  entryPoints: ["src/worker/index.ts"],
  outfile: "dist/worker/index.mjs",
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  target: "node26",
  sourcemap: true,
  logLevel: "info",
});
