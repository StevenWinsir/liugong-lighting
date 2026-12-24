import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/** 门户列表里整张可点的卡片：标题、状态、一两行说明。 */
export function LinkCard({
  href,
  title,
  badge,
  children,
}: {
  href: string;
  title: string;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-4 rounded-card border border-border bg-background p-4 transition-colors hover:border-control md:p-5"
    >
      <span className="min-w-0 grow">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium text-heading">{title}</span>
          {badge}
        </span>
        {children}
      </span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" />
    </Link>
  );
}
