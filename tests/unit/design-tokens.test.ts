import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/globals.css", "utf8");
const colors = Object.fromEntries(
  [...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1]!, match[2]!]),
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(colors[foreground]!), luminance(colors[background]!)].sort(
    (a, b) => b - a,
  );
  return (light! + 0.05) / (dark! + 0.05);
}

describe("设计变量", () => {
  it("品牌色与 handoff 7.2 一致", () => {
    expect(colors).toMatchObject({
      heading: "#0e1320",
      primary: "#0e1320",
      accent: "#f5a524",
      link: "#b45309",
      body: "#475467",
      muted: "#667085",
      background: "#ffffff",
      surface: "#fafaf9",
      success: "#067647",
      info: "#175cd3",
      danger: "#b42318",
    });
  });

  it.each([
    ...["heading", "body", "muted", "link", "danger"].flatMap((text) => [
      [text, "background"],
      [text, "surface"],
    ]),
    ["heading", "hover"],
    ["muted", "hover"],
    ["on-primary", "primary"],
    ["on-primary", "primary-hover"],
    ["on-primary", "danger"],
    ["on-accent", "accent"],
    ["on-accent", "accent-hover"],
    ["on-inverse", "inverse"],
    ["on-inverse", "inverse-raised"],
    ["on-inverse-muted", "inverse"],
    ["on-inverse-muted", "inverse-raised"],
    ["body", "neutral-soft"],
    ["success", "success-soft"],
    ["info", "info-soft"],
    ["warning", "warning-soft"],
    ["danger", "danger-soft"],
    ["body", "danger-soft"],
    ["body", "warning-soft"],
  ])("文字 %s 在 %s 上的对比度不低于 4.5:1", (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["control", "background"],
    ["control", "surface"],
    ["ring", "background"],
    ["accent", "inverse"],
  ])("控件边框和焦点 %s 在 %s 上不低于 3:1", (color, background) => {
    expect(contrast(color, background)).toBeGreaterThanOrEqual(3);
  });
});

/** R2-T5：组件和页面只能引用变量。Logo 与占位图是图片文件，不在检查范围。 */
describe("组件代码中没有具体色值", () => {
  const files = globSync("src/{app,components}/**/*.{ts,tsx}");
  const palette =
    "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
  const forbidden = [
    /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i,
    /\b(?:rgba?|hsla?|oklch|oklab|hwb|color-mix)\(/i,
    new RegExp(`-(?:${palette})-\\d{2,3}\\b`),
    /\b(?:bg|text|border|outline|fill|stroke|from|via|to|ring)-(?:white|black)\b/,
  ];

  it("能找到要检查的文件", () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it.each(files)("%s", (file) => {
    const lines = readFileSync(file, "utf8").split("\n");
    const hits = lines.filter((line) => forbidden.some((pattern) => pattern.test(line)));
    expect(hits).toEqual([]);
  });

  it.each([
    'className="text-[#fff]"',
    "color: rgb(1 2 3)",
    'className="bg-red-500"',
    'className="text-white"',
  ])("规则本身能识别：%s", (sample) => {
    expect(forbidden.some((pattern) => pattern.test(sample))).toBe(true);
  });
});
