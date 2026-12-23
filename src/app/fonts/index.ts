import localFont from "next/font/local";

/**
 * Inter 可变字体（SIL OFL 1.1，许可见同目录 OFL.txt），只含拉丁字符。
 * unicode-range 排除中文引号、破折号、省略号所在的 U+2000 区段，否则这些标点会用西文字形显示；
 * 关闭自动回退字体，避免回退的 Arial 抢在中文字体之前生效。
 */
export const inter = localFont({
  src: "./inter-latin-wght-normal.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-inter",
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+2212, U+20AC" }],
});
