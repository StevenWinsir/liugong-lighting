import type { Metadata } from "next";

/** 生产环境由 src/proxy.ts 拦截；其他环境也不允许收录。 */
export const metadata: Metadata = {
  title: "组件展示页",
  robots: { index: false, follow: false },
};

export default function DesignSystemLayout({ children }: LayoutProps<"/design-system">) {
  return children;
}
