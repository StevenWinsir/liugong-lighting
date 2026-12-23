import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../cn";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const toneStyles: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-body",
  info: "bg-info-soft text-info",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

/** 徽标：只读的状态或数量。状态要同时有图标或文字，不能只靠颜色。 */
export function Badge({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap",
        toneStyles[tone],
        className,
      )}
      {...props}
    />
  );
}

/** 标签：分类或筛选条件。传入 onRemove 时右侧出现移除按钮。 */
export function Tag({
  children,
  disabled = false,
  onRemove,
}: {
  children: ReactNode;
  disabled?: boolean;
  onRemove?: () => void;
}) {
  return (
    <span
      {...(disabled ? { role: "group", "aria-disabled": true } : {})}
      className={cn(
        "inline-flex items-center rounded-control border border-border bg-background text-sm text-heading",
        onRemove ? "min-h-11 pl-3" : "px-3 py-1",
        disabled && "opacity-50",
      )}
    >
      {children}
      {onRemove ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          className="inline-flex size-11 items-center justify-center rounded-control text-muted enabled:hover:text-heading"
        >
          <X aria-hidden className="size-4" />
          <span className="sr-only">移除{children}</span>
        </button>
      ) : null}
    </span>
  );
}
