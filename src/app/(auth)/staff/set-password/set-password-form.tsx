"use client";

import Link from "next/link";
import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { loginLimits } from "@/config/limits";
import { routes } from "@/config/routes";
import { setPasswordSchema } from "@/modules/identity/client";
import { setPasswordAction } from "./actions";

/** 令牌在网址的 # 后面，只有浏览器能读到，提交时才发给服务器。 */
const readToken = () =>
  new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";

export function SetPasswordForm() {
  const [done, setDone] = useState(false);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: setPasswordSchema,
    action: setPasswordAction,
    extra: () => ({ token: readToken() }),
    onSuccess: () => {
      window.history.replaceState(null, "", window.location.pathname);
      setDone(true);
    },
  });

  if (done) {
    return (
      <Alert
        tone="success"
        title="密码已设置"
        action={
          <Button asChild>
            <Link href={routes.staffLogin}>去登录</Link>
          </Button>
        }
      >
        其他设备上的登录已全部退出，请用新密码登录。
      </Alert>
    );
  }
  return (
    <form {...formProps} className="grid gap-5">
      <Field
        label="新密码"
        hint={`至少 ${loginLimits.staffPasswordMinLength} 位，建议用几个不相关的词连起来，不要与其他网站相同。`}
        error={errors.password}
        required
      >
        {(control) => (
          <Input type="password" name="password" autoComplete="new-password" {...control} />
        )}
      </Field>
      <Field label="再输入一次" error={errors.confirmation} required>
        {(control) => (
          <Input type="password" name="confirmation" autoComplete="new-password" {...control} />
        )}
      </Field>
      {errors.token ? (
        <Alert tone="danger" title="链接不完整">
          请从邮件中重新打开完整的链接，或联系管理员重新发送。
        </Alert>
      ) : null}
      <FormFailure failure={failure} />
      <Button {...submitProps}>保存密码</Button>
    </form>
  );
}
