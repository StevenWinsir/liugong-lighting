import { randomUUID } from "node:crypto";
import COS from "cos-nodejs-sdk-v5";
import { getEnv } from "@/config/env";
import {
  contentDisposition,
  deleteObject,
  headObject,
  issueUploadCredential,
  publicUrl,
  putObject,
  signPrivateLink,
  targetOf,
} from "@/server/storage";

/**
 * 检查 COS 的配置是否符合要求（handoff 14.7，运维手册“腾讯云 COS”）。
 * 只写入和删除自己的几个小文件，不碰其他内容。配置好或更换密钥后各运行一次：npm run cos:check
 */
const env = getEnv();
const folder = `${env.APP_ENV}/cos-check/${randomUUID()}`;
const key = `${folder}/own.txt`;
const otherKey = `${folder}/other.txt`;
const publicKey = `${folder}/public.txt`;
const body = Buffer.from("cos-check");
const type = "text/plain";
const origin = new URL(env.APP_BASE_URL).origin;
const target = targetOf("private");
const at = { Bucket: target.bucket, Region: target.region };
const uploadBase = target.local
  ? `http://${target.local.domain}`
  : `https://${target.bucket}.cos.${target.region}.myqcloud.com`;

let failures = 0;
async function check(name: string, run: () => Promise<boolean | string>): Promise<void> {
  let result: boolean | string;
  try {
    result = await run();
  } catch (error) {
    const { message, code, error: detail } = error as { message?: string; code?: string; error?: { Code?: string } };
    result = code ?? detail?.Code ?? message ?? "未知错误";
  }
  if (result !== true) failures += 1;
  console.log(`${result === true ? "通过" : "不通过"}  ${name}${typeof result === "string" ? `：${result}` : ""}`);
}
/** 期望被 COS 以 403 拒绝 */
const rejected = (action: Promise<unknown>) =>
  action.then(
    () => "没有被拒绝",
    (error: { statusCode?: number }) => error.statusCode === 403 || `返回 ${error.statusCode}`,
  );
const statusOf = async (url: string) => (await fetch(url)).status;

try {
  await check("服务端可以写入、读取私有桶", async () => {
    await putObject("private", otherKey, body, type);
    return (await headObject("private", otherKey))?.size === body.length;
  });
  await check("服务端可以写入公开桶，自定义域名能直接访问", async () => {
    await putObject("public", publicKey, body, type);
    const response = await fetch(publicUrl(publicKey), { headers: { Referer: env.APP_BASE_URL } });
    return response.status === 200 || `返回 ${response.status}`;
  });
  await check("私有桶拒绝没有签名的访问", async () => {
    const status = await statusOf(`${env.COS_PRIVATE_DOMAIN}/${otherKey}`);
    return status === 403 || `返回 ${status}`;
  });
  await check("签名链接可以下载，并带原始文件名", async () => {
    const disposition = contentDisposition("attachment", "中文 文件名.txt");
    const response = await fetch(await signPrivateLink({ key: otherKey, contentType: type, disposition }));
    return (
      (response.status === 200 && response.headers.get("content-disposition") === disposition) ||
      `返回 ${response.status}`
    );
  });

  let temporary: COS | undefined;
  await check("可以申请临时凭证", async () => {
    const credential = await issueUploadCredential(key);
    temporary = new COS({
      SecretId: credential.secretId,
      SecretKey: credential.secretKey,
      SecurityToken: credential.sessionToken,
      ...(target.local && { Domain: target.local.domain, Protocol: target.local.protocol }),
    });
    return true;
  });
  const cos = temporary;
  if (cos) {
    await check("临时凭证可以上传指定的文件", async () => {
      await cos.putObject({ ...at, Key: key, Body: body });
      return true;
    });
    await check("临时凭证不能写入其他路径", () => rejected(cos.putObject({ ...at, Key: otherKey, Body: body })));
    await check("临时凭证不能读取文件", () => rejected(cos.getObject({ ...at, Key: otherKey })));
    await check("临时凭证不能删除文件", () => rejected(cos.deleteObject({ ...at, Key: key })));
  }

  await check("跨域规则允许本站上传", async () => {
    const response = await fetch(`${uploadBase}/${key}`, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "authorization,content-md5,content-type,x-cos-security-token",
      },
    });
    const allowed = response.headers.get("access-control-allow-origin");
    return (response.ok && (allowed === origin || allowed === "*")) || `返回 ${response.status}`;
  });
  await check("跨域规则暴露 ETag", async () => {
    const link = await signPrivateLink({ key: otherKey, contentType: type });
    const response = await fetch(link, { headers: { Origin: origin } });
    const exposed = response.headers.get("access-control-expose-headers") ?? "";
    return /\betag\b/i.test(exposed) || "没有暴露，大文件会在最后合并时失败";
  });
  await check("跨域规则不允许其他网站", async () => {
    const response = await fetch(`${uploadBase}/${key}`, {
      method: "OPTIONS",
      headers: { Origin: "https://cos-check.invalid", "Access-Control-Request-Method": "PUT" },
    });
    return !response.headers.get("access-control-allow-origin") || "任何网站都能跨域访问";
  });
} finally {
  await Promise.allSettled([
    deleteObject("private", key),
    deleteObject("private", otherKey),
    deleteObject("public", publicKey),
  ]);
}
console.log("以下需要在控制台查看：私有桶已开启版本控制、公开桶防盗链、费用与流量告警、未完成分块的生命周期。");
if (failures > 0) {
  console.error(`有 ${failures} 项不通过，配置方法见 docs/runbook.md。`);
  process.exitCode = 1;
}
