"use client";

import { useState } from "react";
import { CodeField } from "@/components/form/code-field";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { passwordSchema, totpSchema } from "@/modules/identity/client";
import { confirmTwoFactorAction, startTwoFactorAction } from "./actions";

type Setup = {
  qrCode: { path: string; size: number };
  secret: string;
  backupCodes: string[];
};

export function TwoFactorSetup() {
  const [setup, setSetup] = useState<Setup>();
  return (
    <div className="mt-6">
      {setup ? <ScanStep {...setup} /> : <PasswordStep onDone={setSetup} />}
    </div>
  );
}

function PasswordStep({ onDone }: { onDone: (setup: Setup) => void }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: passwordSchema,
    action: startTwoFactorAction,
    onSuccess: onDone,
  });
  return (
    <form {...formProps} className="grid gap-5">
      <Field label="当前密码" hint="再次确认是您本人操作。" error={errors.password} required>
        {(control) => (
          <Input type="password" name="password" autoComplete="current-password" {...control} />
        )}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps}>开始设置</Button>
    </form>
  );
}

function ScanStep({ qrCode, secret, backupCodes }: Setup) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: totpSchema,
    action: confirmTwoFactorAction,
  });
  return (
    <div className="grid gap-6">
      <section>
        <h2 className="text-h3">1. 用手机验证器扫码</h2>
        <p className="mt-1 text-sm">
          可用腾讯身份验证器（微信小程序）、Microsoft Authenticator 或 Google Authenticator。
        </p>
        <svg
          role="img"
          aria-label="两步验证二维码"
          viewBox={`0 0 ${qrCode.size} ${qrCode.size}`}
          className="mt-3 size-48 bg-background"
          shapeRendering="crispEdges"
        >
          <path d={qrCode.path} className="fill-heading" />
        </svg>
        <p className="mt-3 text-sm">
          不能扫码时，在验证器里手动输入密钥：
          <code className="font-mono break-all text-heading">{secret}</code>
        </p>
      </section>
      <section>
        <h2 className="text-h3">2. 保存备用码</h2>
        <Alert tone="warning" title="离开本页后不再显示" className="mt-3">
          手机丢失时用备用码登录，每个只能用一次。请抄写或打印，不要和密码放在一起。
        </Alert>
        <ul aria-label="备用码" className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-heading">
          {backupCodes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
      </section>
      <form {...formProps} className="grid gap-5">
        <h2 className="text-h3">3. 输入验证器显示的数字</h2>
        <CodeField label="动态验证码" error={errors.code} />
        <FormFailure failure={failure} />
        <Button {...submitProps}>完成开启</Button>
      </form>
    </div>
  );
}
