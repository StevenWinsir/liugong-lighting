import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** 登记自定义变量名，否则 text-h1（字号）会被误认成颜色而与 text-body 互相覆盖。 */
const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["display", "h1", "h2", "h3", "base", "sm"],
      radius: ["control", "card"],
      shadow: ["overlay"],
      container: ["site", "prose"],
    },
  },
});

/** 合并样式类，后写的覆盖先写的。 */
export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}
