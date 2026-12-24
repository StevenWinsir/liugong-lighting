import { createReadStream } from "node:fs";
import COS from "cos-nodejs-sdk-v5";
import { backupPolicy } from "@/config/backup";
import type { Backup } from "./create";

export type BackupBucket = {
  secretId: string;
  secretKey: string;
  region: string;
  bucket: string;
  /** 只在测试中使用：连接 COS 替身 */
  local?: string;
};

/** 把备份和说明存到异地桶，核对大小后返回路径。 */
export async function uploadBackup(target: BackupBucket, folder: string, backup: Backup): Promise<string> {
  const cos = new COS({
    SecretId: target.secretId,
    SecretKey: target.secretKey,
    Timeout: backupPolicy.uploadTimeoutMs,
    ...(target.local && { Domain: target.local, Protocol: "http:" }),
  });
  const at = { Bucket: target.bucket, Region: target.region };
  const { createdAt, file, size } = backup.manifest;
  const key = `${folder}/${createdAt.slice(0, 7)}/${file}`;
  try {
    // 先传内容再传说明：有说明的一定是完整的
    await cos.uploadFile({ ...at, Key: key, FilePath: backup.path, SliceSize: 20 * 1024 * 1024 });
    const { headers } = await cos.headObject({ ...at, Key: key });
    if (Number(headers?.["content-length"]) !== size) throw new Error("大小与本机不一致");
    await cos.putObject({ ...at, Key: `${key}.json`, Body: createReadStream(backup.manifestPath) });
  } catch (error) {
    // SDK 的错误对象带有签名，只取错误码
    const { code, message, statusCode } = error as { code?: string; message?: string; statusCode?: number };
    throw new Error(`备份没有传到异地桶：${code ?? message ?? "未知错误"}（${statusCode ?? 0}）`);
  }
  return key;
}
