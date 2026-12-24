import Link from "next/link";
import { cn } from "../cn";

/** 列表筛选：条件写进网址，刷新和分享后不变。 */
export function FilterLinks({
  label,
  items,
}: {
  label: string;
  items: ReadonlyArray<{ label: string; href: string; active: boolean; count?: number }>;
}) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.active ? "true" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-control border px-4 text-sm font-medium transition-colors",
                item.active
                  ? "border-primary bg-primary text-on-primary"
                  : "border-control bg-background text-heading hover:bg-hover",
              )}
            >
              {item.label}
              {item.count === undefined ? null : (
                <span className="tabular-nums">{item.count}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
