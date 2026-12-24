import type { ComponentProps } from "react";
import { cn } from "../cn";

/** 表格：列太多时在自己的区域内横向滚动，不撑宽页面。滚动区可用键盘到达。 */
export function Table({ label, className, ...props }: ComponentProps<"table"> & { label: string }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      // relative：让单元格里供读屏使用的隐藏文字也留在滚动区内，否则会撑宽整页
      className="relative overflow-x-auto rounded-card border border-border"
    >
      <table className={cn("w-full border-collapse text-sm", className)} {...props} />
    </div>
  );
}

export function TableRow({ className, ...props }: ComponentProps<"tr">) {
  return (
    <tr
      className={cn(
        "border-b border-border transition-colors last:border-b-0 [tbody>&]:hover:bg-surface",
        className,
      )}
      {...props}
    />
  );
}

type CellProps = {
  /** 金额、数量：等宽数字并右对齐 */
  numeric?: boolean;
};

const cellStyles = (numeric: boolean) =>
  cn("px-4 py-3 whitespace-nowrap", numeric ? "text-right tabular-nums" : "text-left");

export function TableHead({
  numeric = false,
  className,
  ...props
}: ComponentProps<"th"> & CellProps) {
  return (
    <th
      scope="col"
      className={cn(cellStyles(numeric), "bg-surface font-medium text-heading", className)}
      {...props}
    />
  );
}

export function TableCell({
  numeric = false,
  className,
  ...props
}: ComponentProps<"td"> & CellProps) {
  return <td className={cn(cellStyles(numeric), className)} {...props} />;
}
