"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { z } from "zod";
import type { ActionResult } from "@/components/form/action-result";
import { CheckboxGroup } from "@/components/form/checkbox-group";
import { FormFailure } from "@/components/form/form-failure";
import { optionsOf } from "@/components/form/options";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  budgetRanges,
  buildingHeights,
  buildingTypes,
  projectAreas,
  serviceTypes,
} from "@/config/business";
import { adminInquiryHref } from "@/config/routes";
import { inquiryUpdateSchema, staffInquirySchema } from "@/modules/inquiry/client";
import { createInquiryAction, updateInquiryAction } from "./actions";

type Values = Partial<
  Record<
    | "contactName"
    | "phone"
    | "email"
    | "buildingType"
    | "city"
    | "projectName"
    | "height"
    | "area"
    | "budgetRange"
    | "expectedDate"
    | "description",
    string | null
  >
> & { services?: readonly string[] };

/** 代客户录入 */
export function NewInquiryForm() {
  const [submissionKey] = useState(() => crypto.randomUUID());
  const [sendReceipt, setSendReceipt] = useState(false);
  return (
    <InquiryFields
      values={{}}
      schema={staffInquirySchema}
      action={createInquiryAction}
      extra={{ submissionKey, sendReceipt }}
      submitLabel="保存询单"
    >
      <Checkbox
        label="给客户发一封回执邮件"
        checked={sendReceipt}
        onCheckedChange={(checked) => setSendReceipt(checked === true)}
      />
    </InquiryFields>
  );
}

/** 修改询单资料 */
export function EditInquiryForm({
  inquiryId,
  version,
  values,
}: {
  inquiryId: string;
  version: number;
  values: Values;
}) {
  return (
    <InquiryFields
      values={values}
      schema={inquiryUpdateSchema}
      action={updateInquiryAction}
      extra={{ inquiryId, version }}
      submitLabel="保存修改"
    />
  );
}

function InquiryFields({
  values,
  schema,
  action,
  extra,
  submitLabel,
  children,
}: {
  values: Values;
  schema: z.ZodType;
  action: (input: unknown) => Promise<ActionResult<{ id: string }>>;
  extra: Record<string, unknown>;
  submitLabel: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [services, setServices] = useState(values.services ?? []);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema,
    action,
    extra: () => ({ ...extra, services }),
    onSuccess: ({ id }) => router.push(adminInquiryHref(id)),
  });

  const text = (
    name: Exclude<keyof Values, "services">,
    label: string,
    options: { required?: boolean; type?: string } = {},
  ) => (
    <Field label={label} error={errors[name]} required={options.required}>
      {(control) => (
        <Input
          {...control}
          name={name}
          type={options.type}
          autoComplete="off"
          defaultValue={values[name] ?? ""}
        />
      )}
    </Field>
  );
  const select = (
    name: Exclude<keyof Values, "services">,
    label: string,
    labels: Readonly<Record<string, string>>,
    required = false,
  ) => (
    <Field label={label} error={errors[name]} required={required}>
      {(control) => (
        <Select
          {...control}
          name={name}
          defaultValue={values[name] ?? undefined}
          options={optionsOf(labels)}
        />
      )}
    </Field>
  );

  return (
    <form {...formProps} className="grid gap-8">
      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-4 text-h3 font-semibold text-heading">联系方式</legend>
        {text("contactName", "联系人", { required: true })}
        {text("phone", "手机号", { required: true, type: "tel" })}
        {text("email", "邮箱", { type: "email" })}
      </fieldset>
      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-4 text-h3 font-semibold text-heading">项目情况</legend>
        {select("buildingType", "建筑类型", buildingTypes, true)}
        {text("city", "所在城市", { required: true })}
        {text("projectName", "项目名称")}
        {select("height", "建筑高度", buildingHeights)}
        {select("area", "建筑面积", projectAreas)}
      </fieldset>
      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-4 text-h3 font-semibold text-heading">服务与要求</legend>
        <Field label="所需服务" error={errors.services} required group className="sm:col-span-2">
          {(control) => (
            <CheckboxGroup
              {...control}
              options={optionsOf(serviceTypes)}
              value={services}
              onValueChange={setServices}
            />
          )}
        </Field>
        {select("budgetRange", "设计预算", budgetRanges)}
        <Field label="希望完成的日期" error={errors.expectedDate}>
          {(control) => (
            <DateInput {...control} name="expectedDate" defaultValue={values.expectedDate ?? ""} />
          )}
        </Field>
        <Field label="需求说明" error={errors.description} className="sm:col-span-2">
          {(control) => (
            <Textarea
              {...control}
              name="description"
              maxLength={2000}
              defaultValue={values.description ?? ""}
            />
          )}
        </Field>
      </fieldset>
      {children}
      <FormFailure failure={failure} />
      <div>
        <Button {...submitProps}>{submitLabel}</Button>
      </div>
    </form>
  );
}
