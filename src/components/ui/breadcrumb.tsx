import { ChevronRight } from "lucide-react";
import Link from "next/link";

/** 面包屑：最后一项是当前页，不可点击。 */
export function Breadcrumb({ items }: { items: ReadonlyArray<{ label: string; href?: string }> }) {
  return (
    <nav aria-label="当前位置">
      <ol className="flex flex-wrap items-center text-sm">
        {items.map((item, index) => (
          <li key={item.label} className="flex items-center">
            {index > 0 ? <ChevronRight aria-hidden className="mx-1 size-4 text-muted" /> : null}
            {item.href ? (
              <Link
                href={item.href}
                className="inline-flex min-h-11 items-center text-body underline-offset-4 hover:text-link hover:underline"
              >
                {item.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-heading">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
