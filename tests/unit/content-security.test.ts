import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "@/config/content-security";
import { productionEnv, testEnv } from "../support/env";

describe("内容安全策略（handoff 16.1）", () => {
  const production = contentSecurityPolicy(productionEnv);

  it("只允许本站和自己的两个存储桶，不允许被嵌入", () => {
    expect(production).toContain("img-src 'self' data: blob: https://static.example.com https://files.example.com;");
    expect(production).toContain(
      "connect-src 'self' https://liugong-private-1250000000.cos.ap-guangzhou.myqcloud.com;",
    );
    expect(production).toContain("frame-ancestors 'none'");
    expect(production).toContain("object-src 'none'");
    expect(production).not.toMatch(/\*|unsafe-eval|http:/);
  });

  it("本机替身用自己的地址；只有开发服务器允许 eval", () => {
    expect(contentSecurityPolicy(testEnv)).toContain(`connect-src 'self' ${testEnv.COS_PRIVATE_DOMAIN};`);
    expect(contentSecurityPolicy(testEnv, { devServer: true })).toContain("'unsafe-eval'");
  });
});
