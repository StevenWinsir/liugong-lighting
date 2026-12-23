import type { ComponentProps } from "react";
import { cn } from "../cn";

/** 官网内容区：最宽 1200 像素，两侧留白随屏幕变化。 */
export function Container({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[calc(var(--container-site)+3rem)] px-4 sm:px-6",
        className,
      )}
      {...props}
    />
  );
}
