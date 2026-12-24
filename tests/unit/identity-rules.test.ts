import { describe, expect, it } from "vitest";
import {
  loginCodeSchema,
  memberSchema,
  profileSchema,
  requestCodeSchema,
  setPasswordSchema,
} from "@/modules/identity/client";
import { safeReturnPath } from "@/modules/identity/return-path";

/** R3-T10：登录后的返回地址只接受站内路径。 */
describe("登录后的返回地址", () => {
  it.each([
    ["/portal", "/portal"],
    ["/portal/quotes/1?tab=a#b", "/portal/quotes/1?tab=a#b"],
    ["/portal/../portal/account", "/portal/account"],
  ])("接受 %s", (next, result) => {
    expect(safeReturnPath(next, "/portal")).toBe(result);
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/portal/../../admin",
    "/portalx",
    "/admin",
    "javascript:alert(1)",
    " /portal",
    "",
    undefined,
    ["/portal/a", "/portal/b"],
  ])("拒绝 %j，回到默认页", (next) => {
    expect(safeReturnPath(next, "/portal")).toBe("/portal");
  });
});

const firstMessage = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message;

describe("输入规则", () => {
  it("邮箱统一小写并去除空格", () => {
    expect(requestCodeSchema.parse({ email: "  Zhang.San@Example.COM " }).email).toBe(
      "zhang.san@example.com",
    );
  });

  it.each([
    ["", "请填写邮箱"],
    [undefined, "请填写邮箱"],
    ["zhang", "请输入正确的邮箱，例如 name@example.com"],
    ["a@b.com,c@d.com", "请输入正确的邮箱，例如 name@example.com"],
    ["a@b.com\r\nBcc: c@d.com", "请输入正确的邮箱，例如 name@example.com"],
    [`${"a".repeat(250)}@b.com`, "邮箱地址过长，请检查"],
  ])("邮箱 %j 不合格时用中文说明", (email, message) => {
    expect(firstMessage(requestCodeSchema.safeParse({ email }))).toBe(message);
  });

  it("验证码允许夹带空格，其他写法不接受", () => {
    expect(loginCodeSchema.parse({ email: "a@b.com", code: " 123 456 " }).code).toBe("123456");
    for (const code of ["12345", "1234567", "12345a", "１２３４５６", undefined]) {
      expect(loginCodeSchema.safeParse({ email: "a@b.com", code }).success).toBe(false);
    }
  });

  it("员工密码至少 12 位，两次输入要一致", () => {
    const check = (password: string, confirmation = password) =>
      firstMessage(setPasswordSchema.safeParse({ token: "t", password, confirmation }));
    expect(check("12345678901")).toBe("密码至少 12 位");
    expect(check("123456789012", "123456789013")).toBe("两次输入的密码不一致");
    expect(check("123456789012")).toBeUndefined();
  });

  it("成员只能是设计师或管理员", () => {
    const member = { name: "王工", email: "w@example.com" };
    expect(memberSchema.safeParse({ ...member, role: "designer" }).success).toBe(true);
    expect(memberSchema.safeParse({ ...member, role: "customer" }).success).toBe(false);
  });

  it("资料的空白内容存为空，电话和类型要合格", () => {
    const blank = { contactName: " ", company: "", contactPhone: "", customerType: "", city: "" };
    expect(Object.values(profileSchema.parse(blank))).toEqual([null, null, null, null, null]);
    for (const contactPhone of ["13800138000", "010-88886666", "+86 138 0013 8000"]) {
      expect(profileSchema.safeParse({ ...blank, contactPhone }).success).toBe(true);
    }
    expect(profileSchema.safeParse({ ...blank, contactPhone: "微信同号" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...blank, customerType: "其他" }).success).toBe(false);
  });
});
