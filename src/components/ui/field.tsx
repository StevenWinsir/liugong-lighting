import { CircleAlert } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "../cn";
import { Spinner } from "./spinner";

type ControlProps = {
  id?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "aria-busy"?: true;
  "aria-required"?: true;
};

/** 表单项：标签、说明、错误、处理中。把 children 收到的属性原样传给控件即可。 */
export function Field({
  label,
  hint,
  error,
  loadingText,
  required = false,
  group = false,
  className,
  children,
}: {
  label: string;
  hint?: string;
  /** 错误文字要说明怎么改，见 handoff 4.5 */
  error?: string;
  /** 正在处理时显示，例如“正在检查” */
  loadingText?: string;
  required?: boolean;
  /** 单选组这类由多个控件组成的项 */
  group?: boolean;
  className?: string;
  children: (control: ControlProps) => ReactNode;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  const messageId = `${id}-message`;
  const describedBy = [hint && hintId, (error || loadingText) && messageId]
    .filter(Boolean)
    .join(" ");
  const Label = group ? "span" : "label";

  return (
    <div className={cn("grid gap-2", className)}>
      <Label
        id={labelId}
        {...(group ? {} : { htmlFor: id })}
        className="text-base leading-6 font-medium text-heading"
      >
        {label}
        {required ? null : <span className="font-normal text-muted">（选填）</span>}
      </Label>
      {hint ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {children({
        ...(group ? { "aria-labelledby": labelId } : { id }),
        "aria-describedby": describedBy || undefined,
        "aria-invalid": error ? true : undefined,
        "aria-busy": loadingText ? true : undefined,
        "aria-required": required ? true : undefined,
      })}
      {error ? (
        <p id={messageId} className="flex gap-1.5 text-sm text-danger">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      ) : loadingText ? (
        <p id={messageId} role="status" className="flex items-center gap-1.5 text-sm text-muted">
          <Spinner className="size-4" />
          {loadingText}
        </p>
      ) : null}
    </div>
  );
}
