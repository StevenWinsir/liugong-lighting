import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "@/server/logger";
import { redact, redactText } from "@/server/redact";

describe("日志脱敏", () => {
  it.each([
    ["联系 13800138000", "联系 138****8000"],
    ["+86 138-0013-8000", "+86 138****8000"],
    ["zhang.san@example.com", "z***@example.com"],
    ["/?email=zhang%40example.com", "/?email=z***@example.com"],
    ["postgresql://app:p@ss@db:5432/x", "postgresql://[已隐藏]@db:5432/x"],
    ["Authorization: Bearer abc.def", "Authorization: Bearer [已隐藏]"],
    ["/verify?code=123456&next=/", "/verify?code=[已隐藏]&next=/"],
    ["GET /a.pdf?q-ak=AKID1&q-signature=ab12&q-url-param-list=", "GET /a.pdf?q-ak=[已隐藏]&q-signature=[已隐藏]&q-url-param-list="],
  ])("%s", (input, expected) => {
    expect(redactText(input)).toBe(expected);
  });

  it("不误伤订单号、时间戳和普通数字", () => {
    for (const text of ["XD20261223001", "1766455200000", "金额 1380013"]) {
      expect(redactText(text)).toBe(text);
    }
    expect(redact({ amount: 12800, at: 1766455200000 })).toEqual({
      amount: 12800,
      at: 1766455200000,
    });
  });

  it("按字段名隐藏密钥，并处理嵌套、数组、数字手机号和循环引用", () => {
    const input: Record<string, unknown> = {
      password: "x",
      headers: { cookie: "sid=1", Authorization: "y" },
      list: [{ phone: 13800138000 }],
    };
    input.self = input;
    expect(redact(input)).toEqual({
      password: "[已隐藏]",
      headers: { cookie: "[已隐藏]", Authorization: "[已隐藏]" },
      list: [{ phone: "138****8000" }],
      self: "[已省略]",
    });
  });

  it("数据库报错附带的查询参数整段隐藏，堆栈保留", () => {
    const text = "Failed query: select $1\nparams: tok3n,第一行\n第二行\n    at run (a.ts:1:2)";
    expect(redactText(text)).toBe(
      "Failed query: select $1\nparams: [已隐藏]\n    at run (a.ts:1:2)",
    );
    expect(redactText("Failed query: x\nparams: tok3n,1")).toBe("Failed query: x\nparams: [已隐藏]");
  });

  it("日志正文、字段、绑定字段和错误堆栈都经过脱敏，请求编号保留", () => {
    let output = "";
    const sink = new Writable({
      write(chunk, _encoding, done) {
        output += String(chunk);
        done();
      },
    });
    createLogger(sink)
      .child({ requestId: "req-12345678" })
      .child({ contact: "a@example.com" })
      .error(
        { err: new Error("发送到 b@example.com 失败"), phone: "13800138000" },
        "通知 13900139000 失败",
      );
    const line = JSON.parse(output) as Record<string, unknown>;
    expect(line).toMatchObject({
      level: "error",
      requestId: "req-12345678",
      phone: "138****8000",
      message: "通知 139****9000 失败",
    });
    expect(output).not.toMatch(/a@example|b@example|1[389]00/);
  });
});
