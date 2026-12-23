import { existsSync, readFileSync } from "node:fs";
import type { NextConfig } from "next";

/** 部署标识：发布脚本在构建前把提交号写入 RELEASE 文件；本机没有该文件时不设置。 */
const releaseFile = new URL("./RELEASE", import.meta.url);
const deploymentId = existsSync(releaseFile)
  ? readFileSync(releaseFile, "utf8").trim() || undefined
  : undefined;

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  deploymentId,
  poweredByHeader: false,
  turbopack: {
    root: import.meta.dirname,
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
