import { tmpdir } from "node:os";
import { join } from "node:path";
import COS from "cos-nodejs-sdk-v5";
import type { UploadTicket } from "@/modules/file";
import { TestCosServer } from "./cos-server";
import { testCosPorts, testEnv } from "./env";

/** 测试用的 COS 替身，端口和密钥与 testEnv 一致。数据放在系统临时目录 */
export const createCosServer = (name: string) =>
  new TestCosServer({
    directory: join(tmpdir(), `liugong-cos-${name}`),
    ports: testCosPorts,
    buckets: { private: testEnv.COS_PRIVATE_BUCKET, public: testEnv.COS_PUBLIC_BUCKET },
    region: testEnv.COS_REGION,
    secretId: testEnv.COS_SECRET_ID,
    secretKey: testEnv.COS_SECRET_KEY,
    origins: ["http://localhost:52888", "http://127.0.0.1:52888"],
  });

/** 只持有某次上传临时凭证的客户端，和浏览器能做的事一样 */
export function clientWith({ target }: UploadTicket) {
  if (!target) throw new Error("这次上传没有凭证");
  const { credential, local } = target;
  const cos = new COS({
    SecretId: credential.secretId,
    SecretKey: credential.secretKey,
    SecurityToken: credential.sessionToken,
    Domain: local!.domain,
    Protocol: local!.protocol,
  });
  return { cos, at: { Bucket: target.bucket, Region: target.region }, key: target.key };
}

/** 用临时凭证把内容传上去 */
export async function uploadWith(ticket: UploadTicket, body: Buffer): Promise<void> {
  const { cos, at, key } = clientWith(ticket);
  await cos.putObject({ ...at, Key: key, Body: body, ContentType: ticket.target!.contentType });
}
