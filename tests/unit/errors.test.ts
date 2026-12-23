import { describe, expect, it } from "vitest";
import { AppError, toPublicError } from "@/server/errors";
import { resolveRequestId } from "@/server/request-id";

describe("错误分类", () => {
  it("可预期的错误直接给出中文提示", () => {
    const error = new AppError("conflict", "内容已被他人更新");
    expect(toPublicError(error, "track-1")).toEqual({ status: 409, message: "内容已被他人更新" });
  });

  it("不可预期的错误只给追踪编号，不带技术细节", () => {
    const result = toPublicError(new Error("relation users does not exist"), "track-1");
    expect(result).toMatchObject({ status: 500, trackingId: "track-1" });
    expect(JSON.stringify(result)).not.toContain("relation");
  });
});

describe("请求编号", () => {
  it("沿用格式正确的编号，其余重新生成", () => {
    expect(resolveRequestId("abcdef0123456789")).toBe("abcdef0123456789");
    for (const bad of [null, "", "short", "含中文的编号abcdef", 'x"}\n{"level":"fatal"']) {
      expect(resolveRequestId(bad)).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});
