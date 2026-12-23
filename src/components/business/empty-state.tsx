import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** 空状态：说明为什么是空的，并给出下一步。 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-card border border-dashed border-control px-6 py-12 text-center">
      <Icon aria-hidden className="size-8 text-muted" strokeWidth={1.5} />
      <p className="mt-4 text-h3 font-semibold text-heading">{title}</p>
      <p className="mt-1 max-w-prose">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
