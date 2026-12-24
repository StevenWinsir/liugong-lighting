"use client";

import type { ComponentProps } from "react";
import { Checkbox } from "../ui/choice";
import type { Option } from "./options";

/** 一组多选。外层用 Field 的 group 显示标签和错误。 */
export function CheckboxGroup({
  options,
  value,
  onValueChange,
  firstRef,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
}: {
  options: readonly Option[];
  value: readonly string[];
  onValueChange: (value: string[]) => void;
  /** 出错时焦点移到第一项 */
  firstRef?: ComponentProps<typeof Checkbox>["ref"];
} & Pick<ComponentProps<"div">, "aria-labelledby" | "aria-describedby"> & {
    "aria-invalid"?: true;
    "aria-required"?: true;
  }) {
  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className="grid sm:grid-cols-2 sm:gap-x-6"
    >
      {options.map((option, index) => (
        <Checkbox
          key={option.value}
          ref={index === 0 ? firstRef : undefined}
          label={option.label}
          checked={value.includes(option.value)}
          aria-invalid={invalid}
          onCheckedChange={(checked) =>
            onValueChange(
              checked ? [...value, option.value] : value.filter((item) => item !== option.value),
            )
          }
        />
      ))}
    </div>
  );
}
