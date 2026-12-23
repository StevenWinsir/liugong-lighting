import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "../cn";
import { buttonVariants } from "./button";
import { pageItems } from "./page-items";

/** 分页：页码写进网址，刷新和分享后位置不变。 */
export function Pagination({
  page,
  pageCount,
  hrefFor,
}: {
  page: number;
  pageCount: number;
  hrefFor: (page: number) => string;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="分页" className="flex flex-wrap items-center gap-1">
      <Step target={page - 1} enabled={page > 1} label="上一页" hrefFor={hrefFor}>
        <ChevronLeft aria-hidden className="size-5" />
      </Step>
      {/* 手机上只显示当前位置，避免页码挤成两行 */}
      <span className="px-3 text-sm tabular-nums sm:hidden">
        第 {page} 页，共 {pageCount} 页
      </span>
      <ol className="hidden items-center gap-1 sm:flex">
        {pageItems(page, pageCount).map((item, index) =>
          item === "gap" ? (
            <li key={`gap-${index}`} aria-hidden className="px-2">
              …
            </li>
          ) : (
            <li key={item}>
              <Link
                href={hrefFor(item)}
                aria-current={item === page ? "page" : undefined}
                aria-label={`第 ${item} 页`}
                className={cn(
                  buttonVariants({ variant: item === page ? "primary" : "ghost", size: "icon" }),
                  "tabular-nums",
                )}
              >
                {item}
              </Link>
            </li>
          ),
        )}
      </ol>
      <Step target={page + 1} enabled={page < pageCount} label="下一页" hrefFor={hrefFor}>
        <ChevronRight aria-hidden className="size-5" />
      </Step>
    </nav>
  );
}

function Step({
  target,
  enabled,
  label,
  hrefFor,
  children,
}: {
  target: number;
  enabled: boolean;
  label: string;
  hrefFor: (page: number) => string;
  children: ReactNode;
}) {
  const className = buttonVariants({ variant: "ghost", size: "icon" });
  return enabled ? (
    <Link href={hrefFor(target)} aria-label={label} className={className}>
      {children}
    </Link>
  ) : (
    <span
      role="link"
      aria-disabled="true"
      aria-label={label}
      className={cn(className, "opacity-50")}
    >
      {children}
    </span>
  );
}
