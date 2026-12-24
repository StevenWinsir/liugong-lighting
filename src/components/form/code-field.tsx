import type { ComponentProps } from "react";
import { Field } from "../ui/field";
import { Input } from "../ui/input";

/** 6 位数字验证码。手机弹出数字键盘，并能自动填入短信或验证器里的号码。 */
export function CodeField({
  error,
  label = "验证码",
  ...props
}: { error?: string; label?: string } & ComponentProps<"input">) {
  return (
    <Field label={label} error={error} required>
      {(control) => (
        <Input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          className="text-xl tracking-widest tabular-nums"
          {...props}
          {...control}
        />
      )}
    </Field>
  );
}
