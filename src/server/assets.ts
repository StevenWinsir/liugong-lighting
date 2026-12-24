import { resolve } from "node:path";

/**
 * 随仓库发布的文件。Web、Worker、命令行脚本和测试都从仓库根目录启动（见 deploy/systemd），
 * 因此按当前目录查找。
 */
export const documentFonts = {
  regular: resolve("assets/fonts/NotoSansSC-Regular.woff"),
  bold: resolve("assets/fonts/NotoSansSC-Bold.woff"),
} as const;

/** public 目录下的文件，参数为网址路径，例如 /brand/logo-horizontal.svg。 */
export const publicFile = (path: string) => resolve("public", path.replace(/^\//, ""));
