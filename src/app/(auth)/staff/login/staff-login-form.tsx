"use client";

import { useState } from "react";
import { CodeField } from "@/components/form/code-field";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { backupCodeSchema, staffLoginSchema, totpSchema } from "@/modules/identity/client";
import { staffLoginAction, verifyBackupCodeAction, verifyTotpAction } from "./actions";

type Step = "password" | "totp" | "backup_code";

export function StaffLoginForm({ next }: { next: string }) {
  const [step, setStep] = useState<Step>("password");
  if (step === "password") return <PasswordStep next={next} onDone={() => setStep("totp")} />;
  const isTotp = step === "totp";
  return (
    <div className="grid gap-5">
      {isTotp ? <TotpStep next={next} /> : <BackupCodeStep next={next} />}
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          variant="ghost"
          className="-ml-3 px-3"
          onClick={() => setStep(isTotp ? "backup_code" : "totp")}
        >
          {isTotp ? "手机不在身边，用备用码" : "改用动态验证码"}
        </Button>
        <Button variant="ghost" className="-mr-3 px-3" onClick={() => setStep("password")}>
          重新输入密码
        </Button>
      </div>
    </div>
  );
}

function PasswordStep({ next, onDone }: { next: string; onDone: () => void }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: staffLoginSchema,
    action: (input) => staffLoginAction(input, next),
    onSuccess: onDone,
  });
  return (
    <form {...formProps} className="grid gap-5">
      <Field label="邮箱" error={errors.email} required>
        {(control) => <Input type="email" name="email" autoComplete="username" {...control} />}
      </Field>
      <Field label="密码" error={errors.password} required>
        {(control) => (
          <Input type="password" name="password" autoComplete="current-password" {...control} />
        )}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps}>登录</Button>
    </form>
  );
}

function TotpStep({ next }: { next: string }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: totpSchema,
    action: (input) => verifyTotpAction(input, next),
  });
  return (
    <form {...formProps} className="grid gap-5">
      <p>密码正确。请打开手机上的验证器，输入当前显示的 6 位数字。</p>
      <CodeField label="动态验证码" error={errors.code} autoFocus />
      <FormFailure failure={failure} />
      <Button {...submitProps}>确认登录</Button>
    </form>
  );
}

function BackupCodeStep({ next }: { next: string }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: backupCodeSchema,
    action: (input) => verifyBackupCodeAction(input, next),
  });
  return (
    <form {...formProps} className="grid gap-5">
      <Field
        label="备用码"
        hint="开启两步验证时保存的备用码，每个只能用一次。"
        error={errors.code}
        required
      >
        {(control) => (
          <Input name="code" autoComplete="off" spellCheck={false} autoFocus {...control} />
        )}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps}>确认登录</Button>
    </form>
  );
}
