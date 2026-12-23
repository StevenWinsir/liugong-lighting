"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";
import { isCurrentPath } from "./current-path";

/** 导航链接：当前所在栏目带 aria-current，样式用 aria-[current=page] 控制。 */
export function NavLink({
  href,
  exact,
  ...props
}: ComponentProps<typeof Link> & { href: string; exact?: boolean }) {
  const pathname = usePathname();
  return (
    <Link
      href={href}
      aria-current={isCurrentPath(pathname, href, exact) ? "page" : undefined}
      {...props}
    />
  );
}
