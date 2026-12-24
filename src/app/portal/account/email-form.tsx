"use client";

import { useState } from "react";
import { CodeStep } from "@/components/form/code-step";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { emailChangeSchema, requestCodeSchema } from "@/modules/identity/client";
import { confirmEmailChangeAction, requestEmailChangeAction } from "./actions";

type Sent = { email: string; sender: string };

export function EmailForm({ currentEmail }: { currentEmail: string }) {
  const [sent, setSent] = useState<Sent>();
  const [done, setDone] = useState(false);
  return (
    <>
      <p className="mt-1">
        当前：<span className="break-all text-heading">{currentEmail}</span>
      </p>
      <div className="mt-6">
        {sent ? (
          <CodeStep
            {...sent}
            schema={emailChangeSchema}
            submitLabel="确认更换"
            verify={confirmEmailChangeAction}
            resend={requestEmailChangeAction}
            onChangeEmail={() => setSent(undefined)}
            onSuccess={() => {
              setSent(undefined);
              setDone(true);
            }}
          />
        ) : (
          <NewEmailStep done={done} onSent={setSent} />
        )}
      </div>
    </>
  );
}

function NewEmailStep({ done, onSent }: { done: boolean; onSent: (sent: Sent) => void }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: requestCodeSchema,
    action: requestEmailChangeAction,
    onSuccess: onSent,
  });
  return (
    <form {...formProps} className="grid gap-5">
      {done ? (
        <Alert tone="success" title="登录邮箱已更换">
          今后请用新邮箱登录，其他设备已退出。
        </Alert>
      ) : null}
      <Field
        label="新邮箱"
        hint="需要用新邮箱收取验证码。更换后，旧邮箱会收到通知。"
        error={errors.email}
        required
      >
        {(control) => <Input type="email" name="email" autoComplete="off" {...control} />}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps} variant="secondary" className="justify-self-start">
        获取验证码
      </Button>
    </form>
  );
}
