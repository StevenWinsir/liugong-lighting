import { join } from "node:path";
import { getEnv } from "@/config/env";
import { TestCosServer } from "../tests/support/cos-server";

/**
 * 本机的 COS 替身，没有腾讯云账号时用它开发和查看上传、下载。文件存在 data/cos，不进入版本库。
 * 只在两个存储桶域名都填本机地址时使用，见 .env.example。
 */
const env = getEnv();
const ports = {
  private: Number(new URL(env.COS_PRIVATE_DOMAIN).port),
  public: Number(new URL(env.COS_PUBLIC_DOMAIN).port),
};
if (env.APP_ENV !== "development" || !env.COS_PRIVATE_DOMAIN.startsWith("http://")) {
  console.error("COS 替身只用于本机开发：APP_ENV 须为 development，COS 域名须为 http://127.0.0.1:端口");
  process.exit(1);
}

const server = new TestCosServer({
  directory: join(import.meta.dirname, "../data/cos"),
  ports,
  buckets: { private: env.COS_PRIVATE_BUCKET, public: env.COS_PUBLIC_BUCKET },
  region: env.COS_REGION,
  secretId: env.COS_SECRET_ID,
  secretKey: env.COS_SECRET_KEY,
  origins: [new URL(env.APP_BASE_URL).origin, "http://localhost:52888", "http://127.0.0.1:52888"],
});
await server.start();
console.log(`COS 替身已启动：私有桶 ${env.COS_PRIVATE_DOMAIN}，公开桶 ${env.COS_PUBLIC_DOMAIN}。按 Ctrl+C 停止。`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void server.stop().then(() => process.exit(0)));
}
