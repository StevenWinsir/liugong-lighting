import type { ComponentProps } from "react";
import { cn } from "../cn";

/** 输入类控件共用的外观：默认、悬停、聚焦、禁用、错误。加载状态由 Field 显示。 */
export const controlStyles = cn(
  "block min-h-11 w-full min-w-0 rounded-control border border-control bg-background px-3 py-2",
  "text-base leading-6 text-heading placeholder:text-muted transition-colors",
  "enabled:hover:border-heading",
  "disabled:cursor-not-allowed disabled:bg-hover disabled:text-muted",
  "aria-invalid:border-danger",
);

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(controlStyles, className)} {...props} />;
}

/**
 * 日期：使用浏览器自带的日期选择。手机上弹出系统选择器，键盘和读屏由浏览器支持，
 * 不需要额外的日历依赖。
 */
export function DateInput({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <Input
      type="date"
      // 焦点落在年、月、日各段时，输入框本身不匹配 focus-visible，需单独显示焦点框
      className={cn("outline-offset-2 outline-ring tabular-nums focus-within:outline-2", className)}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={4} className={cn(controlStyles, "min-h-28", className)} {...props} />;
}
