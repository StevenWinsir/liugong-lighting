import Link from "next/link";
import type { ReactNode } from "react";
import type { NavItem } from "@/config/navigation";
import { Logo } from "../brand/logo";
import { Container } from "./container";
import { NavLink } from "./nav-link";
import { MAIN_ID, SkipLink } from "./skip-link";

/**
 * 客户门户框架：顶部一行栏目，手机上横向滑动。
 * account 放账户与退出，由 R3 接入登录状态后传入。
 */
export function PortalShell({
  homeHref,
  navigation,
  account,
  children,
}: {
  homeHref: string;
  navigation: readonly NavItem[];
  account?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <SkipLink />
      <header className="sticky top-0 z-40 border-b border-border bg-background">
        <Container className="flex h-16 items-center justify-between gap-4">
          <Link href={homeHref} className="flex min-h-11 items-center">
            <Logo className="h-7 sm:h-8" />
          </Link>
          {account}
        </Container>
        <Container>
          <nav aria-label="客户门户导航" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <ul className="flex w-max gap-1">
              {navigation.map((item) => (
                <li key={item.href}>
                  <NavLink
                    href={item.href}
                    exact={item.exact}
                    className="flex min-h-11 items-center border-b-2 border-transparent px-3 text-body transition-colors -outline-offset-2! hover:text-heading aria-[current=page]:border-accent aria-[current=page]:font-medium aria-[current=page]:text-heading"
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </Container>
      </header>
      <main id={MAIN_ID} tabIndex={-1} className="grow py-8 outline-none">
        <Container>{children}</Container>
      </main>
    </div>
  );
}
