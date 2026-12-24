"use client";

import Link from "next/link";
import { useState } from "react";
import { CodeStep } from "@/components/form/code-step";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { legalNavigation } from "@/config/navigation";
import { loginCodeSchema, loginRequestSchema } from "@/modules/identity/client";
import { loginAction, requestCodeAction } from "./actions";

type Sent = { email: string; sender: string };

export function CustomerLoginForm({ next }: { next: string }) {
  const [sent, setSent] = useState<Sent>();
  /** 主动勾选过一次后，换邮箱重填时保留 */
  const [agreed, setAgreed] = useState(false);
  if (!sent) return <EmailStep agreed={agreed} onAgreedChange={setAgreed} onSent={setSent} />;
  return (
    <CodeStep
      {...sent}
      schema={loginCodeSchema}
      submitLabel="登录"
      verify={(input) => loginAction(input, next)}
      // 上一步已经勾选同意，重新获取时不再询问
      resend={(input) => requestCodeAction({ ...input, consent: "on" })}
      onChangeEmail={() => setSent(undefined)}
    />
  );
}

function EmailStep({
  agreed,
  onAgreedChange,
  onSent,
}: {
  agreed: boolean;
  onAgreedChange: (agreed: boolean) => void;
  onSent: (sent: Sent) => void;
}) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: loginRequestSchema,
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
      <div>
        <Checkbox
          name="consent"
          checked={agreed}
          onCheckedChange={(checked) => onAgreedChange(checked === true)}
          label={
            <>
              我已阅读并同意
              {legalNavigation.map(({ label, href }) => (
                <Link
                  key={href}
                  href={href}
                  target="_blank"
                  className="text-link underline underline-offset-4"
                >
                  《{label}》
                </Link>
              ))}
            </>
          }
          aria-required
          aria-invalid={errors.consent ? true : undefined}
          aria-describedby={errors.consent ? "consent-error" : undefined}
        />
        {errors.consent ? (
          <p id="consent-error" className="text-sm text-danger">
            {errors.consent}
          </p>
        ) : null}
      </div>
      <FormFailure failure={failure} />
      <Button {...submitProps}>获取验证码</Button>
    </form>
  );
}
