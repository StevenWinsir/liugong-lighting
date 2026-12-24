"use client";

import { useState, type ReactNode } from "react";
import type { z } from "zod";
import type { ActionResult } from "@/components/form/action-result";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";

type Errors = Readonly<Record<string, string>>;

/** 弹窗里的小表单。失败时留在弹窗内并保留已填内容，成功后关闭。 */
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
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={title} description={description}>
        <DialogForm
          {...{ schema, action, extra, submitLabel, children }}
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
