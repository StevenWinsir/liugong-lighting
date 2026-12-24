import { getEnv, getPublicAssetDomain } from "@/config/env";
import { uploadPolicy } from "@/config/upload";
import { callStorage } from "./client";

/** 中文文件名按 RFC 6266 编码；不认识这种写法的老旧程序会用前面的英文名。 */
export function contentDisposition(kind: "attachment" | "inline", fileName: string): string {
  const extension = /\.[a-z0-9]+$/i.exec(fileName)?.[0] ?? "";
  const encoded = encodeURIComponent(fileName).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="file${extension}"; filename*=UTF-8''${encoded}`;
}

type LinkOptions = {
  key: string;
  contentType: string;
  /** 传入时附带原始文件名；缩略图不需要 */
  disposition?: string;
};

/** 私有文件的短时链接。文件名和类型都在签名范围内，拿到链接的人改不了。 */
export async function signPrivateLink({ key, contentType, disposition }: LinkOptions): Promise<string> {
  const domain = new URL(getEnv().COS_PRIVATE_DOMAIN);
  return callStorage(
    "签发链接",
    "private",
    (cos, at) =>
      new Promise<string>((resolve, reject) => {
        cos.getObjectUrl(
          {
            ...at,
            Key: key,
            Domain: domain.host,
            Protocol: domain.protocol,
            Expires: uploadPolicy.downloadLinkTtlMinutes * 60,
            Sign: true,
            Query: {
              "response-content-type": contentType,
              "response-cache-control": "private, no-store",
              ...(disposition && { "response-content-disposition": disposition }),
            },
          },
          (error, data) => (error ? reject(error) : resolve(data.Url)),
        );
      }),
  );
}

/** 公开文件的长期地址，由 CDN 提供。 */
export function publicUrl(key: string): string {
  return `${getPublicAssetDomain()}/${key}`;
}
