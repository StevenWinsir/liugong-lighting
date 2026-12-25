"use client";

import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { invoiceProfileSchema } from "@/modules/finance/client";
import { saveInvoiceProfileAction } from "./actions";

type Profile = Record<"title" | "taxNumber" | "email" | "phone" | "address", string | null>;

/** 开票信息（R8-03）。改动只影响以后开的发票。 */
export function InvoiceForm({ profile }: { profile: Profile | null }) {
  const [saved, setSaved] = useState(false);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: invoiceProfileSchema,
    action: saveInvoiceProfileAction,
    onSuccess: () => setSaved(true),
  });
  const text = (
    name: keyof Profile,
    label: string,
    { type = "text", required = false, hint, maxLength }: { type?: string; required?: boolean; hint?: string; maxLength: number },
  ) => (
    <Field label={label} hint={hint} error={errors[name]} required={required}>
      {(control) => (
        <Input {...control} name={name} type={type} defaultValue={profile?.[name] ?? ""} maxLength={maxLength} />
      )}
    </Field>
  );
  return (
    <form {...formProps} onChange={() => setSaved(false)} className="mt-6 grid gap-5">
      {text("title", "发票抬头", { required: true, hint: "与营业执照上的名称一致。", maxLength: 100 })}
      {text("taxNumber", "税号", { required: true, hint: "统一社会信用代码，18 位。", maxLength: 20 })}
      <div className="grid items-start gap-5 sm:grid-cols-2">
        {text("email", "收票邮箱", { type: "email", hint: "电子发票发到这里。", maxLength: 254 })}
        {text("phone", "收票电话", { type: "tel", hint: "寄纸质发票时使用。", maxLength: 30 })}
      </div>
      {text("address", "收件地址", { hint: "要纸质发票时填写。", maxLength: 200 })}
      <FormFailure failure={failure} />
      {saved ? <Alert tone="success" title="开票信息已保存" /> : null}
      <Button {...submitProps} className="justify-self-start">
        更新开票信息
      </Button>
    </form>
  );
}
