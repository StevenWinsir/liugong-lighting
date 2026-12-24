import * as stsModule from "qcloud-cos-sts";
import { z } from "zod";
import { getEnv } from "@/config/env";
import { uploadPolicy } from "@/config/upload";
import { StorageError, targetOf, type BucketTarget } from "./client";

/** 这个包是旧式模块，类型声明里没有写：Node 直接运行时方法都在 default 上，打包后则在模块本身。 */
const sts = "default" in stsModule ? (stsModule.default as typeof stsModule) : stsModule;

/** 直传需要的动作。没有读取和删除，也不能用在别的路径（handoff 14.2）。 */
const UPLOAD_ACTIONS = [
  "PutObject",
  "InitiateMultipartUpload",
  "ListMultipartUploads",
  "ListParts",
  "UploadPart",
  "CompleteMultipartUpload",
  "AbortMultipartUpload",
].map((action) => `name/cos:${action}`);

export function uploadPolicyFor({ bucket, region }: BucketTarget, key: string) {
  const appId = bucket.slice(bucket.lastIndexOf("-") + 1);
  return {
    version: "2.0",
    statement: [
      {
        effect: "allow",
        action: UPLOAD_ACTIONS,
        resource: [`qcs::cos:${region}:uid/${appId}:${bucket}/${key}`],
      },
    ],
  };
}

export type UploadCredential = {
  secretId: string;
  secretKey: string;
  sessionToken: string;
  /** 秒，以签发方的时钟为准 */
  startTime: number;
  expiredTime: number;
};

const credentialSchema = z.object({
  startTime: z.number().int(),
  expiredTime: z.number().int(),
  credentials: z.object({
    tmpSecretId: z.string().min(1),
    tmpSecretKey: z.string().min(1),
    sessionToken: z.string().min(1),
  }),
});

const DURATION_SECONDS = uploadPolicy.credentialTtlMinutes * 60;

async function requestCredential(target: BucketTarget, key: string): Promise<stsModule.CredentialData> {
  const env = getEnv();
  const policy = uploadPolicyFor(target, key);
  if (!target.local) {
    return sts.getCredential({
      secretId: env.COS_SECRET_ID,
      secretKey: env.COS_SECRET_KEY,
      region: target.region,
      durationSeconds: DURATION_SECONDS,
      policy,
    });
  }
  const response = await fetch(`${target.local.protocol}//${target.local.domain}/_sts`, {
    method: "POST",
    body: JSON.stringify({ secretId: env.COS_SECRET_ID, durationSeconds: DURATION_SECONDS, policy }),
    signal: AbortSignal.timeout(5_000),
  });
  return (await response.json()) as stsModule.CredentialData;
}

/** 申请只能往这一个路径上传的临时密钥。 */
export async function issueUploadCredential(key: string): Promise<UploadCredential> {
  let data: unknown;
  try {
    data = await requestCredential(targetOf("private"), key);
  } catch (error) {
    // 原始错误里有请求参数，只保留错误码
    const { Code, code } = (error ?? {}) as { Code?: string; code?: string };
    throw new StorageError("申请临时凭证", Code ?? code ?? "NetworkError", 0);
  }
  const parsed = credentialSchema.safeParse(data);
  if (!parsed.success) throw new StorageError("申请临时凭证", "UnexpectedResponse", 200);
  const { credentials, startTime, expiredTime } = parsed.data;
  return {
    secretId: credentials.tmpSecretId,
    secretKey: credentials.tmpSecretKey,
    sessionToken: credentials.sessionToken,
    startTime,
    expiredTime,
  };
}
