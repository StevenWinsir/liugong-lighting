import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { MAIN_ID, SkipLink } from "@/components/layout/skip-link";
import { routes } from "@/config/routes";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  // 登录页网址可能带有返回地址，不把它发给其他网站
  referrer: "same-origin",
};

/** 登录相关页面的共用框架：只有标志和一张卡片，不放其他导航。 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-surface px-4 py-10 sm:py-20">
      <SkipLink />
      <header>
        <Link href={routes.home} className="flex min-h-11 items-center">
          <Logo className="h-8 sm:h-9" />
        </Link>
      </header>
      <main
        id={MAIN_ID}
        tabIndex={-1}
        className="mt-8 w-full max-w-md rounded-card border border-border bg-background p-6 outline-none sm:p-8"
      >
        {children}
      </main>
    </div>
  );
}
