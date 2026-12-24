"use client";

import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { customerTypes } from "@/config/business";
import { profileSchema } from "@/modules/identity/client";
import { updateProfileAction } from "./actions";

type Profile = Record<
  "contactName" | "company" | "contactPhone" | "customerType" | "city",
  string | null
>;

const typeOptions = Object.entries(customerTypes).map(([value, label]) => ({ value, label }));

export function ProfileForm({ profile }: { profile: Profile }) {
  const [saved, setSaved] = useState(false);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: profileSchema,
    action: updateProfileAction,
    onSuccess: () => setSaved(true),
  });
  const text = (name: Exclude<keyof Profile, "customerType">, label: string, autoComplete: string) => (
    <Field label={label} error={errors[name]}>
      {(control) => (
        <Input
          name={name}
          type={name === "contactPhone" ? "tel" : "text"}
          autoComplete={autoComplete}
          defaultValue={profile[name] ?? ""}
          {...control}
        />
      )}
    </Field>
  );

  return (
    <form {...formProps} onChange={() => setSaved(false)} className="mt-6 grid gap-5">
      <div className="grid items-start gap-5 sm:grid-cols-2">
        {text("contactName", "联系人", "name")}
        {text("contactPhone", "联系电话", "tel")}
        {text("company", "单位名称", "organization")}
        {text("city", "所在城市", "address-level2")}
        <Field label="客户类型" error={errors.customerType}>
          {(control) => (
            <Select
              name="customerType"
              defaultValue={profile.customerType ?? undefined}
              options={typeOptions}
              {...control}
            />
          )}
        </Field>
      </div>
      <FormFailure failure={failure} />
      {saved ? <Alert tone="success" title="资料已保存" /> : null}
      <Button {...submitProps} className="justify-self-start">
        保存
      </Button>
    </form>
  );
}
