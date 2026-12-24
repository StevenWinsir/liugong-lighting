"use client";

import { useState } from "react";
import { CodeStep } from "@/components/form/code-step";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { loginCodeSchema, requestCodeSchema } from "@/modules/identity/client";
import { loginAction, requestCodeAction } from "./actions";

type Sent = { email: string; sender: string };

export function CustomerLoginForm({ next }: { next: string }) {
  const [sent, setSent] = useState<Sent>();
  if (!sent) return <EmailStep onSent={setSent} />;
  return (
    <CodeStep
      {...sent}
      schema={loginCodeSchema}
      submitLabel="登录"
      verify={(input) => loginAction(input, next)}
      resend={requestCodeAction}
      onChangeEmail={() => setSent(undefined)}
    />
  );
}

function EmailStep({ onSent }: { onSent: (sent: Sent) => void }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: requestCodeSchema,
    action: requestCodeAction,
    onSuccess: onSent,
  });
  return (
    <form {...formProps} className="grid gap-5">
      <Field label="邮箱" error={errors.email} required>
        {(control) => (
          <Input
            type="email"
            name="email"
            autoComplete="email"
            placeholder="name@example.com"
            {...control}
          />
        )}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps}>获取验证码</Button>
    </form>
  );
}
