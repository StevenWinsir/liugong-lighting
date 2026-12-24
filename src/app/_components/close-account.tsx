"use client";

import Link from "next/link";
import { useState } from "react";
import type { ActionResult } from "@/components/form/action-result";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { closeAccountSchema } from "@/modules/privacy/client";

/** 注销账号，客户本人和管理员代办共用（R8-07）。注销后留在原处显示结果，不跳转。 */
export function CloseAccount({
  customerId,
  action,
  back,
}: {
  customerId: string;
  action: (input: unknown) => Promise<ActionResult<unknown>>;
  back: { label: string; href: string };
}) {
  const [closed, setClosed] = useState(false);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: closeAccountSchema,
    action,
    extra: () => ({ customerId }),
    onSuccess: () => setClosed(true),
  });
  if (closed) {
    return (
      <Alert
        tone="success"
        title="账号已注销"
        action={
          <Button asChild variant="secondary">
            <Link href={back.href}>{back.label}</Link>
          </Button>
        }
      >
        个人信息已经去除，确认邮件已发到原来的邮箱。
      </Alert>
    );
  }
  return (
    <form {...formProps} className="grid gap-5">
      <Field
        label="输入登录邮箱以确认"
        hint="注销后不能恢复。"
        error={errors.confirmation}
        required
      >
        {(control) => <Input {...control} name="confirmation" type="email" autoComplete="off" maxLength={254} />}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps} variant="danger" className="justify-self-start">
        注销账号
      </Button>
    </form>
  );
}
