import Link from "next/link";
import type { ReactNode } from "react";
import { siteNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { Logo } from "../brand/logo";
import { Button } from "../ui/button";
import { Container } from "./container";
import { NavLink } from "./nav-link";
import { SiteMenu } from "./site-menu";

/** 官网页头：始终固定在顶部，“提交需求”在任何宽度都可见。登录状态由页面层单独加载后传入。 */
export function SiteHeader({
  account,
  menuAccount,
}: {
  /** 桌面导航里的登录或账户链接 */
  account: ReactNode;
  /** 手机菜单里的登录或账户链接 */
  menuAccount: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <Container className="flex h-16 items-center gap-2 lg:h-18">
        <Link href={routes.home} className="mr-auto flex min-h-11 items-center">
          <Logo className="h-7 sm:h-9" />
        </Link>
        <nav aria-label="主导航" className="hidden md:block">
          <ul className="flex">
            {siteNavigation.map((item) => (
              <li key={item.href}>
                <NavLink
                  href={item.href}
                  className="flex min-h-11 items-center rounded-control px-3 text-heading transition-colors hover:bg-hover aria-[current=page]:text-link lg:px-4"
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {account}
        <Button asChild className="px-4 sm:px-5">
          <Link href={routes.inquiry}>提交需求</Link>
        </Button>
        <SiteMenu account={menuAccount} />
      </Container>
    </header>
  );
}
