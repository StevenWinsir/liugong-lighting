import { build } from "esbuild";

/** 服务器上要执行的命令。打包后不需要 tsx 等开发依赖，宝塔安装包里只带运行依赖（决定 0010）。 */
const commands = [
  "admin-create",
  "backup-daily",
  "backup-restore",
  "check-env",
  "cos-check",
  "db-backup",
  "db-migrate",
  "db-seed",
  "files-cleanup",
  "works-import",
];

// 依赖不打包，运行时从 node_modules 读取
await build({
  entryPoints: {
    "worker/index": "src/worker/index.ts",
    ...Object.fromEntries(commands.map((name) => [`scripts/${name}`, `scripts/${name}.ts`])),
  },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  target: "node26",
  sourcemap: true,
  logLevel: "info",
});
