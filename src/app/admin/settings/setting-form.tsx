"use client";

import { useState, type ReactNode } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { settingSchemas, type SettingGroup } from "@/modules/content/client";
import { saveSettingsAction } from "./actions";

export type SettingField = {
  key: string;
  label: string;
  hint?: string;
  required?: boolean;
  kind?: "text" | "long" | "date";
  value: string;
};

/** 一组设置。文字项按 fields 列出，其他控件放在 children 里，内容由 extra 给出。 */
export function SettingForm({
  group,
  revision,
  fields = [],
  extra,
  children,
}: {
  group: SettingGroup;
  revision: string;
  fields?: readonly SettingField[];
  extra?: Record<string, unknown>;
  children?: ReactNode;
}) {
  const [saved, setSaved] = useState(false);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: settingSchemas[group],
    action: (input) => saveSettingsAction(group, input),
    extra: () => ({ ...extra, revision }),
    onSuccess: () => setSaved(true),
  });
  return (
    // 多选、开关不触发表单的 change，点一下也算有改动
    <form
      {...formProps}
      onChange={() => setSaved(false)}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('[role="checkbox"], [role="switch"]')) {
          setSaved(false);
        }
      }}
      className="grid gap-5"
    >
      {fields.map(({ key, label, hint, required, kind = "text", value }) => (
        <Field key={key} label={label} hint={hint} error={errors[key]} required={required}>
          {(control) => {
            const props = { ...control, name: key, defaultValue: value };
            if (kind === "long") return <Textarea {...props} rows={value.length > 500 ? 16 : 5} />;
            if (kind === "date") return <DateInput {...props} className="max-w-60" />;
            return <Input {...props} autoComplete="off" />;
          }}
        </Field>
      ))}
      {children}
      <FormFailure failure={failure} />
      {saved ? <Alert tone="success" title="已保存，立即生效" /> : null}
      <Button {...submitProps} className="justify-self-start">
        保存
      </Button>
    </form>
  );
}
