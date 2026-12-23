import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../cn";

const stateLabels = { done: "已完成", current: "进行中", upcoming: "未开始" } as const;

/** 流程时间线：项目进度、询单跟进等按先后排列的内容。 */
export function Timeline({
  items,
}: {
  items: ReadonlyArray<{
    id: string;
    title: string;
    state: keyof typeof stateLabels;
    time?: string;
    detail?: ReactNode;
  }>;
}) {
  return (
    <ol>
      {items.map((item) => (
        <li
          key={item.id}
          aria-current={item.state === "current" ? "step" : undefined}
          className="group relative flex gap-4 pb-8 last:pb-0"
        >
          <span
            aria-hidden
            className={cn(
              "absolute top-7 bottom-1 left-3 w-px group-last:hidden",
              item.state === "done" ? "bg-primary" : "bg-border",
            )}
          />
          <span
            aria-hidden
            className={cn(
              "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border-2",
              item.state === "done" && "border-primary bg-primary text-on-primary",
              item.state === "current" && "border-link",
              item.state === "upcoming" && "border-control",
            )}
          >
            {item.state === "done" ? <Check className="size-3.5" strokeWidth={3} /> : null}
            {item.state === "current" ? <span className="size-2 rounded-full bg-link" /> : null}
          </span>
          <div className="min-w-0">
            <p className="font-medium text-heading">{item.title}</p>
            <p className="text-sm text-muted tabular-nums">
              {stateLabels[item.state]}
              {item.time ? ` · ${item.time}` : ""}
            </p>
            {item.detail ? <div className="mt-1 text-sm">{item.detail}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
