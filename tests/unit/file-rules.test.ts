import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadPolicy, uploadScenes } from "@/config/upload";
import { createUploadSchema, formatBytes, formatOf, rejectionOf } from "@/modules/file/rules";
import { contentTypeOf, matchesFormat } from "@/modules/file/signature";
import { contentDisposition } from "@/server/storage";
import { uploadPolicyFor } from "@/server/storage/credential";
import { testEnv } from "../support/env";
import { executable, samples } from "../support/samples";

const formats = [...new Set(Object.values(uploadScenes).flatMap((scene) => [...scene.formats]))];

describe("文件头识别", () => {
  it("每种允许的格式都有样本", () => {
    expect(Object.keys(samples).sort()).toEqual([...formats].sort());
  });

  it.each(formats)("%s 的内容与扩展名相符时通过", (format) => {
    expect(matchesFormat(format, samples[format]!)).toBe(true);
  });

  it.each(formats)("可执行文件改名为 %s 时拒绝", (format) => {
    expect(matchesFormat(format, executable)).toBe(false);
  });

  it.each(formats)("网页内容改名为 %s 时拒绝", (format) => {
    const html = Buffer.from("<!doctype html><script>alert(1)</script>".repeat(5));
    expect(matchesFormat(format, html)).toBe(false);
  });

  it("不同格式互相冒充时拒绝", () => {
    expect(matchesFormat("mp4", samples.heic!)).toBe(false);
    expect(matchesFormat("heic", samples.mp4!)).toBe(false);
    expect(matchesFormat("jpg", samples.png!)).toBe(false);
    expect(matchesFormat("dxf", samples.dwg!)).toBe(false);
  });

  it("空内容和不认识的格式一律拒绝", () => {
    expect(matchesFormat("jpg", Buffer.alloc(0))).toBe(false);
    expect(matchesFormat("svg", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBe(false);
  });

  it("下载类型由扩展名决定，不会是网页", () => {
    for (const format of formats) expect(contentTypeOf(format)).not.toContain("html");
    expect(contentTypeOf("exe")).toBe("application/octet-stream");
  });
});

describe("上传规则", () => {
  const input = {
    scene: "inquiryAttachment",
    draftId: "4b0a7a52-6a55-4b43-9d64-1f1a4f5f0f0a",
    name: "立面图.dwg",
    size: 1024,
    modifiedAt: 1_700_000_000_000,
  };

  it("扩展名不分大小写，jpeg 按 jpg 处理", () => {
    expect(formatOf("现场照片.JPEG")).toBe("jpg");
    expect(formatOf("a.b.PDF")).toBe("pdf");
    expect(formatOf("没有扩展名")).toBe("");
  });

  it.each(["svg", "html", "exe", "sh"])("不接受 %s", (extension) => {
    for (const scene of Object.keys(uploadScenes) as (keyof typeof uploadScenes)[]) {
      expect(rejectionOf(scene, { name: `a.${extension}`, size: 1 })).toContain("不支持这种格式");
    }
  });

  it("大小限制与场景一致，提示说明怎么改", () => {
    const { maxBytes } = uploadScenes.inquiryAttachment;
    expect(rejectionOf("inquiryAttachment", { name: "a.zip", size: maxBytes })).toBeNull();
    expect(rejectionOf("inquiryAttachment", { name: "a.zip", size: maxBytes + 1 })).toContain("500 MB");
    expect(rejectionOf("inquiryAttachment", { name: "a.zip", size: 0 })).toContain("空文件");
  });

  it("文件名去掉路径、控制字符和方向控制符", () => {
    const parse = (name: string) => createUploadSchema.parse({ ...input, name }).name;
    expect(parse("立面图.dwg")).toBe("立面图.dwg");
    expect(parse("../../etc/a.pdf")).toBe(".._.._etc_a.pdf");
    expect(parse("图纸\u202Efdp.zip")).toBe("图纸_fdp.zip");
    expect(parse("a\r\nSet-Cookie: x.pdf")).toBe("a__Set-Cookie: x.pdf");
  });

  it("拒绝不认识的场景和不合格的参数", () => {
    for (const patch of [{ scene: "avatar" }, { draftId: "1" }, { size: 1.5 }, { name: "" }, { modifiedAt: -1 }]) {
      expect(createUploadSchema.safeParse({ ...input, ...patch }).success).toBe(false);
    }
  });

  it("文件大小显示", () => {
    expect([0, 1023, 1536, 20 * 1024 ** 2, 1.5 * 1024 ** 3].map(formatBytes)).toEqual([
      "0 B",
      "1023 B",
      "1.5 KB",
      "20 MB",
      "1.5 GB",
    ]);
  });
});

describe("下载文件名", () => {
  it("中文名按标准编码，另给一个英文名兜底", () => {
    const value = contentDisposition("attachment", "滨江酒店 立面图(终稿)'1'.pdf");
    expect(value).toBe(
      "attachment; filename=\"file.pdf\"; filename*=UTF-8''%E6%BB%A8%E6%B1%9F%E9%85%92%E5%BA%97%20%E7%AB%8B%E9%9D%A2%E5%9B%BE%28%E7%BB%88%E7%A8%BF%29%271%27.pdf",
    );
    // 全部是可打印的 ASCII，不会破坏响应头
    expect(value).toMatch(/^[\x20-\x7e]+$/);
  });
});

describe("临时凭证", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.doUnmock("qcloud-cos-sts");
  });
  const key = "production/inquiryAttachment/202701/a.pdf";

  it("只授权一个路径和上传动作", () => {
    const { statement } = uploadPolicyFor(
      { bucket: "liugong-private-1250000000", region: "ap-guangzhou" },
      key,
    );
    expect(statement).toHaveLength(1);
    expect(statement[0]!.resource).toEqual([
      `qcs::cos:ap-guangzhou:uid/1250000000:liugong-private-1250000000/${key}`,
    ]);
    for (const action of statement[0]!.action) {
      expect(action).not.toMatch(/Get|Head|Delete|\*/);
    }
  });

  it("真实环境用官方组件申请，有效期 30 分钟；出错时不带出密钥", async () => {
    const env = {
      ...testEnv,
      COS_PUBLIC_DOMAIN: "https://static.example.com",
      COS_PRIVATE_DOMAIN: "https://files.example.com",
    };
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const getCredential = vi.fn().mockResolvedValue({
      startTime: 1,
      expiredTime: 1801,
      credentials: { tmpSecretId: "id", tmpSecretKey: "key", sessionToken: "token" },
    });
    vi.doMock("qcloud-cos-sts", () => ({ getCredential }));
    vi.resetModules();
    const { issueUploadCredential } = await import("@/server/storage");
    expect(await issueUploadCredential(key)).toEqual({
      secretId: "id",
      secretKey: "key",
      sessionToken: "token",
      startTime: 1,
      expiredTime: 1801,
    });
    expect(getCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        durationSeconds: uploadPolicy.credentialTtlMinutes * 60,
        region: "ap-guangzhou",
        policy: expect.objectContaining({ version: "2.0" }),
      }),
    );

    getCredential.mockRejectedValue({ Code: "AuthFailure", config: { data: testEnv.COS_SECRET_KEY } });
    const error = await issueUploadCredential(key).catch((reason: unknown) => reason);
    expect(String(error)).toContain("AuthFailure");
    expect(JSON.stringify(error)).not.toContain(testEnv.COS_SECRET_KEY);
  });
});
