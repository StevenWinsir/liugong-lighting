import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { EnvError, getEnv } from "@/config/env";

/**
 * 启动前核对配置，由 deploy/baota/liugong.sh 调用：变量齐全，并且与安装包构建时用的一致。
 * 这三项在构建时写进了页面，不一致时图片打不开或表单提交失败，又很难看出原因。
 */
type BuildInfo = { APP_BASE_URL: string; COS_PUBLIC_DOMAIN: string; encryptionKeySha256: string };

try {
  const env = getEnv();
  const built = JSON.parse(readFileSync("BUILD_INFO.json", "utf8")) as BuildInfo;
  const problems = [
    ...(["APP_BASE_URL", "COS_PUBLIC_DOMAIN"] as const)
      .filter((name) => env[name] !== built[name])
      .map((name) => `${name}：安装包是 ${built[name]}，.env.local 是 ${env[name]}`),
    ...(createHash("sha256").update(env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY).digest("hex") !==
    built.encryptionKeySha256
      ? ["NEXT_SERVER_ACTIONS_ENCRYPTION_KEY：与 GitHub 里的同名密钥不同"]
      : []),
  ];
  if (problems.length > 0) {
    console.error(
      ["配置与安装包不一致：", ...problems.map((problem) => `  - ${problem}`), "改成一致，或在 GitHub 修改后重新打包。"].join("\n"),
    );
    process.exitCode = 1;
  } else {
    console.log("配置核对通过");
  }
} catch (error) {
  if (!(error instanceof EnvError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
