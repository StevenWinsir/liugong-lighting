"use client";

import { Check } from "lucide-react";
import {
  Checkbox as CheckboxPrimitive,
  RadioGroup as RadioPrimitive,
  Switch as SwitchPrimitive,
} from "radix-ui";
import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "../cn";

/** 整行都可点击，高度不小于 44 像素。 */
const rowStyles =
  "flex min-h-11 items-start gap-3 py-2.5 text-base leading-6 text-heading has-disabled:opacity-50";
const boxStyles = cn(
  "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center border border-control bg-background",
  "text-on-primary transition-colors enabled:hover:border-heading disabled:cursor-not-allowed",
  "data-[state=checked]:border-primary data-[state=checked]:bg-primary aria-invalid:border-danger",
);

type LabelledProps = { label: ReactNode };

/** 多选。协议类勾选不得默认选中，见 handoff 16.2。 */
export function Checkbox({
  label,
  className,
  ...props
}: Omit<ComponentProps<typeof CheckboxPrimitive.Root>, "children"> & LabelledProps) {
  const fallbackId = useId();
  const id = props.id ?? fallbackId;
  return (
    <div className={cn(rowStyles, className)}>
      <CheckboxPrimitive.Root {...props} id={id} className={cn(boxStyles, "rounded-sm")}>
        <CheckboxPrimitive.Indicator>
          <Check aria-hidden className="size-4" strokeWidth={3} />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      <label htmlFor={id} className="-my-2.5 grow py-2.5">
        {label}
      </label>
    </div>
  );
}

export function RadioGroup({
  options,
  className,
  "aria-invalid": invalid,
  "aria-busy": busy,
  ...props
}: Omit<ComponentProps<typeof RadioPrimitive.Root>, "children"> & {
  options: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
}) {
  const id = useId();
  return (
    <RadioPrimitive.Root
      aria-invalid={invalid}
      aria-busy={busy}
      className={cn("grid", className)}
      {...props}
    >
      {options.map((option) => (
        <div key={option.value} className={rowStyles}>
          <RadioPrimitive.Item
            id={`${id}-${option.value}`}
            value={option.value}
            disabled={option.disabled}
            className={cn(boxStyles, "rounded-full", invalid && "border-danger")}
          >
            <RadioPrimitive.Indicator className="size-2 rounded-full bg-on-primary" />
          </RadioPrimitive.Item>
          <label htmlFor={`${id}-${option.value}`} className="-my-2.5 grow py-2.5">
            {option.label}
          </label>
        </div>
      ))}
    </RadioPrimitive.Root>
  );
}

/** 开关：拨动后立即生效的设置用它，需要提交的表单用多选。 */
export function Switch({
  label,
  className,
  ...props
}: Omit<ComponentProps<typeof SwitchPrimitive.Root>, "children"> & LabelledProps) {
  const fallbackId = useId();
  const id = props.id ?? fallbackId;
  return (
    <div className={cn(rowStyles, "items-center", className)}>
      <SwitchPrimitive.Root
        {...props}
        id={id}
        className={cn(
          "inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-control px-0.5 transition-colors",
          "enabled:hover:bg-muted disabled:cursor-not-allowed aria-invalid:bg-danger",
          "data-[state=checked]:bg-primary enabled:data-[state=checked]:hover:bg-primary-hover",
        )}
      >
        <SwitchPrimitive.Thumb className="size-5 rounded-full bg-background transition-transform data-[state=checked]:translate-x-5" />
      </SwitchPrimitive.Root>
      <label htmlFor={id} className="-my-2.5 grow py-2.5">
        {label}
      </label>
    </div>
  );
}
