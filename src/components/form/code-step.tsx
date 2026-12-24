"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { loginLimits } from "@/config/limits";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import type { ActionResult } from "./action-result";
import { CodeField } from "./code-field";
import { FormFailure } from "./form-failure";
import { useActionForm } from "./use-action-form";

/** 倒计时秒数，归零后停止。 */
function useCountdown(seconds: number) {
  const [left, setLeft] = useState(seconds);
  const running = left > 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setLeft((value) => value - 1), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return [left, setLeft] as const;
}

/** 输入邮件验证码：登录和更换邮箱共用。含重新获取、换邮箱和“没收到”的提示。 */
export function CodeStep({
  email,
  sender,
  schema,
  submitLabel,
  verify,
  resend,
  onChangeEmail,
  onSuccess,
}: {
  email: string;
  /** 发件人地址，方便在垃圾箱里查找 */
  sender: string;
  schema: z.ZodType;
  submitLabel: string;
  verify: (input: Record<string, unknown>) => Promise<ActionResult<unknown>>;
  resend: (input: Record<string, unknown>) => Promise<ActionResult<unknown>>;
  onChangeEmail: () => void;
  onSuccess?: () => void;
}) {
  const extra = () => ({ email });
  const code = useActionForm({ schema, action: verify, extra, onSuccess });
  const [left, setLeft] = useCountdown(loginLimits.codeResendSeconds);
  const again = useActionForm({
    schema: z.unknown(),
    action: resend,
    extra,
    onSuccess: () => setLeft(loginLimits.codeResendSeconds),
  });

  return (
    <div className="grid gap-5">
      <Alert title={`验证码已发送到 ${email}`}>
        {loginLimits.codeTtlMinutes} 分钟内有效。没收到请查看垃圾箱，发件人是{" "}
        <span className="inline-block max-w-full wrap-anywhere">{sender}</span>
      </Alert>
      <form {...code.formProps} className="grid gap-5">
        <CodeField error={code.errors.code} autoFocus />
        <FormFailure failure={code.failure} />
        <Button {...code.submitProps}>{submitLabel}</Button>
      </form>
      <FormFailure failure={again.failure} />
      <div className="flex flex-wrap justify-between gap-2">
        <form {...again.formProps}>
          <Button
            {...again.submitProps}
            variant="ghost"
            className="-ml-3 px-3"
            disabled={again.submitProps.disabled || left > 0}
          >
            {left > 0 ? `${left} 秒后可重新获取` : "重新获取验证码"}
          </Button>
        </form>
        <Button variant="ghost" className="-mr-3 px-3" onClick={onChangeEmail}>
          换一个邮箱
        </Button>
      </div>
    </div>
  );
}
