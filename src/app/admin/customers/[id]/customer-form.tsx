"use client";

import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { optionsOf } from "@/components/form/options";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { customerSources, customerTypes } from "@/config/business";
import { customerRecordSchema } from "@/modules/identity/client";
import { updateCustomerAction } from "./actions";

type CustomerRecord = {
  id: string;
  revision: string;
  source: string;
} & Record<
  "contactName" | "company" | "contactPhone" | "customerType" | "city" | "internalNote",
  string | null
>;

export function CustomerForm({ customer }: { customer: CustomerRecord }) {
  const [saved, setSaved] = useState(false);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: customerRecordSchema,
    action: updateCustomerAction,
    extra: () => ({ customerId: customer.id, revision: customer.revision }),
    onSuccess: () => setSaved(true),
  });
  const text = (name: "contactName" | "company" | "contactPhone" | "city", label: string) => (
    <Field label={label} error={errors[name]}>
      {(control) => (
        <Input {...control} name={name} autoComplete="off" defaultValue={customer[name] ?? ""} />
      )}
    </Field>
  );
  return (
    <form {...formProps} onChange={() => setSaved(false)} className="grid gap-5">
      <div className="grid items-start gap-5 sm:grid-cols-2">
        {text("contactName", "联系人")}
        {text("contactPhone", "联系电话")}
        {text("company", "单位名称")}
        {text("city", "所在城市")}
        <Field label="客户类型" error={errors.customerType}>
          {(control) => (
            <Select
              {...control}
              name="customerType"
              defaultValue={customer.customerType ?? undefined}
              options={optionsOf(customerTypes)}
            />
          )}
        </Field>
        <Field label="来源" error={errors.source} required>
          {(control) => (
            <Select
              {...control}
              name="source"
              defaultValue={customer.source}
              options={optionsOf(customerSources)}
            />
          )}
        </Field>
      </div>
      <Field label="内部备注" hint="客户看不到。" error={errors.internalNote}>
        {(control) => (
          <Textarea
            {...control}
            name="internalNote"
            maxLength={2000}
            defaultValue={customer.internalNote ?? ""}
          />
        )}
      </Field>
      <FormFailure failure={failure} />
      {saved ? <Alert tone="success" title="档案已保存" /> : null}
      <Button {...submitProps} className="justify-self-start">
        保存档案
      </Button>
    </form>
  );
}
