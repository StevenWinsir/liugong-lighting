import { describe, expect, it } from "vitest";
import { cn } from "@/components/cn";
import { positionFromKey, positionFromPointer } from "@/components/business/compare-position";
import { formatFen } from "@/components/business/format-fen";
import { isCurrentPath } from "@/components/layout/current-path";
import { telHref } from "@/components/tel-href";
import { pageItems } from "@/components/ui/page-items";

describe("金额显示", () => {
  it.each([
    [0, "¥0.00"],
    [5, "¥0.05"],
    [100, "¥1.00"],
    [123_456_789, "¥1,234,567.89"],
    [-5_005, "-¥50.05"],
    [Number.MAX_SAFE_INTEGER, "¥90,071,992,547,409.91"],
  ])("%d 分显示为 %s", (fen, expected) => {
    expect(formatFen(fen)).toBe(expected);
  });

  it.each([1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])("拒绝不是整数分的金额：%d", (fen) => {
    expect(() => formatFen(fen)).toThrow(RangeError);
  });
});

describe("日夜对比滑块", () => {
  it.each([
    ["ArrowLeft", 50, 45],
    ["ArrowRight", 98, 100],
    ["ArrowDown", 3, 0],
    ["ArrowUp", 50, 55],
    ["PageUp", 50, 70],
    ["PageDown", 10, 0],
    ["Home", 50, 0],
    ["End", 50, 100],
  ])("按 %s，%d 变为 %d", (key, from, to) => {
    expect(positionFromKey(key, from)).toBe(to);
  });

  it("不处理的按键交还给浏览器", () => {
    expect(positionFromKey("Tab", 50)).toBeNull();
  });

  it("指针位置换算后不越界", () => {
    const box = { left: 100, width: 400 };
    expect(positionFromPointer(200, box)).toBe(25);
    expect(positionFromPointer(0, box)).toBe(0);
    expect(positionFromPointer(900, box)).toBe(100);
    expect(positionFromPointer(10, { left: 0, width: 0 })).toBe(0);
  });
});

describe("分页页码", () => {
  it.each([
    [1, 1, [1]],
    [1, 3, [1, 2, 3]],
    [3, 5, [1, 2, 3, 4, 5]],
    [1, 12, [1, 2, "gap", 12]],
    [4, 12, [1, 2, 3, 4, 5, "gap", 12]],
    [6, 12, [1, "gap", 5, 6, 7, "gap", 12]],
    [12, 12, [1, "gap", 11, 12]],
  ])("第 %d 页，共 %d 页", (page, count, expected) => {
    expect(pageItems(page, count)).toEqual(expected);
  });
});

describe("导航与样式工具", () => {
  it("只高亮所在栏目", () => {
    expect(isCurrentPath("/works/a", "/works")).toBe(true);
    expect(isCurrentPath("/workshop", "/works")).toBe(false);
    expect(isCurrentPath("/admin/quotes", "/admin", true)).toBe(false);
    expect(isCurrentPath("/admin", "/admin", true)).toBe(true);
  });

  it("拨号链接去掉分隔符，保留国际区号", () => {
    expect(telHref("0755-1234 5678")).toBe("tel:075512345678");
    expect(telHref("+86 138 0013 8000")).toBe("tel:+8613800138000");
  });

  it("自定义字号和文字颜色可以同时使用", () => {
    expect(cn("text-h1 text-body")).toBe("text-h1 text-body");
    expect(cn("text-h1", "text-h2")).toBe("text-h2");
    expect(cn("rounded-control", "rounded-card")).toBe("rounded-card");
  });
});
