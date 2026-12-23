import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../cn";
import { Spinner } from "./spinner";

export const buttonVariants = cva(
  [
    "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-control",
    "text-base leading-6 font-medium whitespace-nowrap transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress",
    "[&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        /** 主按钮，每页只有一个 */
        primary:
          "bg-primary text-on-primary enabled:hover:bg-primary-hover [a&]:hover:bg-primary-hover",
        /** 深色背景上的主按钮 */
        accent: "bg-accent text-on-accent enabled:hover:bg-accent-hover [a&]:hover:bg-accent-hover",
        secondary:
          "border border-control bg-background text-heading enabled:hover:bg-hover [a&]:hover:bg-hover",
        /** 深色背景上的次按钮 */
        inverse:
          "border border-on-inverse-muted text-on-inverse enabled:hover:bg-inverse-raised [a&]:hover:bg-inverse-raised",
        ghost: "text-heading enabled:hover:bg-hover [a&]:hover:bg-hover",
        danger:
          "bg-danger text-on-primary enabled:hover:bg-danger-hover [a&]:hover:bg-danger-hover",
      },
      size: {
        default: "px-5 py-2",
        large: "min-h-13 px-7 py-3",
        icon: "size-11 p-0",
      },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    /** 用子元素代替 button，例如链接 */
    asChild?: boolean;
    /** 处理中：立即禁用，防止重复提交 */
    loading?: boolean;
  };

export function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}
