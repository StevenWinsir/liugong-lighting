import type { ReactNode } from "react";
import { cn } from "../cn";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-control bg-border", className)} />;
}

/** 包住一组骨架，读屏只播报一次“正在加载”。 */
export function LoadingArea({
  label = "正在加载",
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
