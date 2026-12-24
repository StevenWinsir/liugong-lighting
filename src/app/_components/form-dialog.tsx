"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import type { z } from "zod";
import type { ActionResult } from "@/components/form/action-result";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";

type Errors = Readonly<Record<string, string>>;

/** 弹窗里的小表单，后台和客户门户共用。失败时留在弹窗内并保留已填内容，成功后关闭。 */
export function FormDialog({
  trigger,
  title,
  description,
  schema,
  action,
  extra,
  submitLabel,
  children,
}: {
  trigger: ReactNode;
  title: string;
  description?: ReactNode;
  schema: z.ZodType;
  action: (input: unknown) => Promise<ActionResult<unknown>>;
  /** 随表单一起提交、不需要填写的内容 */
  extra: Record<string, unknown>;
  submitLabel: string;
  children?: (errors: Errors) => ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const failed = useRef(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // 失败往往是因为内容已被别人改动，关掉弹窗后显示最新的
        if (!next && failed.current) router.refresh();
        failed.current = false;
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={title} description={description}>
        <DialogForm
          {...{ schema, extra, submitLabel, children }}
          action={async (input) => {
            const result = await action(input);
            failed.current = !result.ok;
            return result;
          }}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function DialogForm({
  schema,
  action,
  extra,
  submitLabel,
  children,
  onDone,
}: Pick<
  Parameters<typeof FormDialog>[0],
  "schema" | "action" | "extra" | "submitLabel" | "children"
> & { onDone: () => void }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema,
    action,
    extra: () => extra,
    onSuccess: onDone,
  });
  return (
    <form {...formProps} className="grid gap-5">
      {children?.(errors)}
      <FormFailure failure={failure} />
      <div className="flex justify-end">
        <Button {...submitProps}>{submitLabel}</Button>
      </div>
    </form>
  );
}
