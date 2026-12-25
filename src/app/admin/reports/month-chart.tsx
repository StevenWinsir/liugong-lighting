import Link from "next/link";
import { cn } from "@/components/cn";

type Point = { month: string; value: number; text: string; href: string };

/** 最大刻度取整到 1、2、5 的倍数，坐标轴上是好读的数。 */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5, 10].find((step) => step * unit >= value) ?? 10) * unit;
}

/**
 * 近 12 个月的柱形图，一张图只画一个指标。每根柱子是一个链接，点击切换到那个月；
 * 指向或用键盘选中时显示数值。全部数字在下方表格里也有，不依赖颜色和悬停。
 */
export function MonthChart({
  title,
  points,
  selected,
  formatTick,
}: {
  title: string;
  points: readonly Point[];
  selected: string;
  formatTick: (value: number) => string;
}) {
  const max = niceMax(Math.max(...points.map(({ value }) => value)));
  return (
    <figure className="rounded-card border border-border bg-background p-4">
      <figcaption className="text-sm font-medium text-heading">{title}</figcaption>
      <div className="mt-4 flex gap-2">
        <div aria-hidden className="flex h-40 shrink-0 flex-col justify-between text-right text-sm leading-none tabular-nums">
          <span>{formatTick(max)}</span>
          <span>{max >= 2 ? formatTick(max / 2) : ""}</span>
          <span>0</span>
        </div>
        <ul aria-label={title} className="flex h-40 min-w-0 grow items-stretch border-t border-b border-t-border border-b-control">
          {points.map(({ month, value, text, href }, index) => (
            <li key={month} className="relative min-w-0 grow basis-0">
              <Link
                href={href}
                scroll={false}
                aria-label={`${month}：${text}`}
                aria-current={month === selected ? "true" : undefined}
                className="group flex h-full items-end justify-center px-px hover:bg-hover focus-visible:bg-hover"
              >
                <span
                  aria-hidden
                  className={cn(
                    "w-full max-w-6 rounded-t-[4px] bg-link",
                    month === selected ? "opacity-100" : "opacity-55 group-hover:opacity-80 group-focus-visible:opacity-80",
                  )}
                  style={{ height: `${value > 0 ? Math.max(1.5, (value / max) * 100) : 0}%` }}
                />
                <span
                  aria-hidden
                  className={cn(
                    "pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-control bg-inverse px-3 py-1.5 text-sm whitespace-nowrap text-on-inverse-muted shadow-overlay group-hover:block group-focus-visible:block",
                    index < 4 ? "left-0" : index > 7 ? "right-0" : "left-1/2 -translate-x-1/2",
                  )}
                >
                  <strong className="font-medium text-on-inverse tabular-nums">{text}</strong> {month}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div aria-hidden className="mt-1 flex justify-between pl-12 text-sm tabular-nums">
        <span>{points[0]!.month}</span>
        <span>{points.at(-1)!.month}</span>
      </div>
    </figure>
  );
}
