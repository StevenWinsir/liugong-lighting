import COS from "cos-nodejs-sdk-v5";
import { getEnv } from "@/config/env";
import type { FileBucket } from "@/db/schema";

/** 存储服务报错。只带错误码和状态，不带请求内容，避免签名进入日志。 */
export class StorageError extends Error {
  constructor(
    readonly operation: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(`存储服务 ${operation} 失败：${code}（${status}）`);
    this.name = "StorageError";
  }
}

export type BucketTarget = {
  bucket: string;
  region: string;
  /** 只有本机替身才有：浏览器和服务端都改连这个地址 */
  local?: { domain: string; protocol: "http:" };
};

/** 本机替身用 http 地址，真实环境一律 https，见 config/env。 */
export function targetOf(bucket: FileBucket): BucketTarget {
  const env = getEnv();
  const url = new URL(bucket === "public" ? env.COS_PUBLIC_DOMAIN : env.COS_PRIVATE_DOMAIN);
  return {
    bucket: bucket === "public" ? env.COS_PUBLIC_BUCKET : env.COS_PRIVATE_BUCKET,
    region: env.COS_REGION,
    ...(url.protocol === "http:" && { local: { domain: url.host, protocol: "http:" as const } }),
  };
}

const clients = new Map<FileBucket, COS>();

function clientFor(bucket: FileBucket): COS {
  let client = clients.get(bucket);
  if (!client) {
    const env = getEnv();
    const { local } = targetOf(bucket);
    client = new COS({
      SecretId: env.COS_SECRET_ID,
      SecretKey: env.COS_SECRET_KEY,
      Timeout: 60_000,
      ...(local && { Domain: local.domain, Protocol: local.protocol }),
    });
    clients.set(bucket, client);
  }
  return client;
}

type SdkFailure = { code?: string; statusCode?: number; error?: { Code?: string } | string };

/** 调用 SDK，并把它的错误对象换成不含请求细节的错误。 */
export async function callStorage<T>(
  operation: string,
  bucket: FileBucket,
  run: (client: COS, location: { Bucket: string; Region: string }) => Promise<T>,
): Promise<T> {
  const target = targetOf(bucket);
  try {
    return await run(clientFor(bucket), { Bucket: target.bucket, Region: target.region });
  } catch (error) {
    const { code, statusCode, error: detail } = (error ?? {}) as SdkFailure;
    const reason = code ?? (typeof detail === "object" ? detail?.Code : undefined) ?? "NetworkError";
    throw new StorageError(operation, reason, statusCode ?? 0);
  }
}
