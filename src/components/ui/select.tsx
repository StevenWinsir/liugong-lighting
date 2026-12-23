"use client";

import { Check, ChevronDown } from "lucide-react";
import { Select as Primitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../cn";
import { controlStyles } from "./input";

type SelectProps = Omit<ComponentProps<typeof Primitive.Root>, "children"> & {
  options: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
  placeholder?: string;
} & Pick<
    ComponentProps<"button">,
    "id" | "className" | "aria-describedby" | "aria-invalid" | "aria-busy" | "aria-label"
  > & { "aria-required"?: boolean };

export function Select({
  options,
  placeholder = "请选择",
  className,
  "aria-required": required,
  ...props
}: SelectProps) {
  const { id, "aria-describedby": describedBy, "aria-invalid": invalid, ...rest } = props;
  const { "aria-busy": busy, "aria-label": label, ...root } = rest;
  return (
    <Primitive.Root required={required} {...root}>
      <Primitive.Trigger
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        aria-busy={busy}
        aria-label={label}
        className={cn(
          controlStyles,
          "flex items-center justify-between gap-2 text-left data-placeholder:text-muted",
          className,
        )}
      >
        <span className="truncate">
          <Primitive.Value placeholder={placeholder} />
        </span>
        <Primitive.Icon asChild>
          <ChevronDown aria-hidden className="size-5 shrink-0 text-muted" />
        </Primitive.Icon>
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content
          position="popper"
          sideOffset={4}
          className={cn(
            "z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width)",
            "overflow-hidden rounded-control border border-border bg-background shadow-overlay",
            "data-[state=open]:animate-fade-in",
          )}
        >
          <Primitive.Viewport className="p-1">
            {options.map((option) => (
              <Primitive.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-3 rounded-control px-3 text-base text-heading",
                  "outline-none select-none data-disabled:opacity-50 data-highlighted:bg-hover",
                  "data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-ring",
                )}
              >
                <Primitive.ItemText>{option.label}</Primitive.ItemText>
                <Primitive.ItemIndicator>
                  <Check aria-hidden className="size-5" />
                </Primitive.ItemIndicator>
              </Primitive.Item>
            ))}
          </Primitive.Viewport>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
