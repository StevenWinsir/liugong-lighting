import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../cn";

const tones = {
  info: { icon: Info, styles: "border-info bg-info-soft [&>svg]:text-info" },
  success: { icon: CircleCheck, styles: "border-success bg-success-soft [&>svg]:text-success" },
  warning: { icon: TriangleAlert, styles: "border-warning bg-warning-soft [&>svg]:text-warning" },
  danger: { icon: CircleAlert, styles: "border-danger bg-danger-soft [&>svg]:text-danger" },
} as const;

/** 提示条。失败用 danger 并给出重试办法，读屏会立即播报。 */
export function Alert({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof tones;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const { icon: Icon, styles } = tones[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-control border p-4", styles, className)}
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 grow">
        <p className="leading-6 font-medium text-heading">{title}</p>
        {children ? <div className="mt-1 text-sm">{children}</div> : null}
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    </div>
  );
}
