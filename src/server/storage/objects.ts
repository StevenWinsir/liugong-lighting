import { createWriteStream } from "node:fs";
import type { FileBucket } from "@/db/schema";
import { callStorage, StorageError, targetOf } from "./client";

export type ObjectInfo = { size: number; checksum: string };

const header = (headers: Record<string, unknown> | undefined, name: string) => {
  const value = headers?.[name];
  return typeof value === "string" ? value : "";
};

/** 对象的大小和 COS 计算的 CRC64；不存在时返回 null。 */
export async function headObject(bucket: FileBucket, key: string): Promise<ObjectInfo | null> {
  try {
    const { headers } = await callStorage("读取信息", bucket, (cos, at) =>
      cos.headObject({ ...at, Key: key }),
    );
    const size = Number(header(headers, "content-length"));
    const checksum = header(headers, "x-cos-hash-crc64ecma");
    if (!Number.isSafeInteger(size) || !/^\d+$/.test(checksum)) {
      throw new StorageError("读取信息", "UnexpectedResponse", 200);
    }
    return { size, checksum };
  } catch (error) {
    if (error instanceof StorageError && error.status === 404) return null;
    throw error;
  }
}

/** 读取开头若干字节，用来识别文件类型。 */
export async function readHead(bucket: FileBucket, key: string, bytes: number): Promise<Buffer> {
  const { Body } = await callStorage("读取开头", bucket, (cos, at) =>
    cos.getObject({ ...at, Key: key, Range: `bytes=0-${bytes - 1}` }),
  );
  return Buffer.from(Body);
}

/** 下载到本机文件，内容不经过内存。 */
export async function downloadObject(bucket: FileBucket, key: string, path: string): Promise<void> {
  await callStorage("下载", bucket, (cos, at) =>
    cos.getObject({ ...at, Key: key, Output: createWriteStream(path, { mode: 0o600 }) }),
  );
}

export async function readObject(bucket: FileBucket, key: string): Promise<Buffer> {
  const { Body } = await callStorage("读取", bucket, (cos, at) =>
    cos.getObject({ ...at, Key: key }),
  );
  return Buffer.from(Body);
}

/** 路径含随机标识，内容不会再变，可以长期缓存（handoff 14.1）。 */
const PUBLIC_CACHE = "public, max-age=31536000, immutable";
const cacheControl = (bucket: FileBucket) => (bucket === "public" ? PUBLIC_CACHE : "private, no-store");

export async function putObject(
  bucket: FileBucket,
  key: string,
  body: Buffer,
  contentType: string,
): Promise<void> {
  await callStorage("写入", bucket, (cos, at) =>
    cos.putObject({
      ...at,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: cacheControl(bucket),
    }),
  );
}

/** 把私有桶里的文件原样复制到公开桶，由 COS 内部完成。 */
export async function publishObject(
  sourceKey: string,
  key: string,
  contentType: string,
): Promise<void> {
  const source = targetOf("private");
  const encoded = sourceKey.split("/").map(encodeURIComponent).join("/");
  await callStorage("复制", "public", (cos, at) =>
    cos.putObjectCopy({
      ...at,
      Key: key,
      CopySource: `${source.bucket}.cos.${source.region}.myqcloud.com/${encoded}`,
      MetadataDirective: "Replaced",
      ContentType: contentType,
      CacheControl: cacheControl("public"),
    }),
  );
}

/** 删除对象。对象本来就不存在时同样算成功。 */
export async function deleteObject(bucket: FileBucket, key: string): Promise<void> {
  await callStorage("删除", bucket, (cos, at) => cos.deleteObject({ ...at, Key: key }));
}

/** 清除某个路径下没有完成的分块。残留分块看不到但会一直计费。 */
export async function abortUploads(bucket: FileBucket, key: string): Promise<void> {
  const { Upload = [] } = await callStorage("查询分块", bucket, (cos, at) =>
    cos.multipartList({ ...at, Prefix: key, Delimiter: "" }),
  );
  for (const upload of Upload) {
    if (upload.Key !== key) continue;
    await callStorage("清除分块", bucket, (cos, at) =>
      cos.multipartAbort({ ...at, Key: key, UploadId: upload.UploadId }),
    );
  }
}
