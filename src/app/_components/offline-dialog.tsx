"use client";

import { useState, type ReactNode } from "react";
import type { z } from "zod";
import type { ActionResult } from "@/components/form/action-result";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { FileUploader } from "./file-uploader";
import { FormDialog } from "./form-dialog";

/**
 * 登记线下确认：客户用电话、微信或书面答复时，由管理员写明经过并上传凭证（handoff 12.2）。
 * 报价和成果共用，具体答复由 children 提供。
 */
export function OfflineDialog({
  schema,
  action,
  extra,
  children,
}: {
  schema: z.ZodType;
  action: (input: unknown) => Promise<ActionResult<unknown>>;
  extra: Record<string, unknown>;
  children: (errors: Readonly<Record<string, string>>) => ReactNode;
}) {
  const [fileIds, setFileIds] = useState<string[]>([]);
  return (
    <FormDialog
      trigger={<Button variant="secondary">登记线下确认</Button>}
      title="登记线下确认"
      description="客户没有在网上操作，而是用电话、微信或书面答复时使用。记录会写明由您登记，不会显示成客户本人操作。"
      schema={schema}
      action={action}
      extra={{ ...extra, fileIds }}
      submitLabel="登记"
    >
      {(errors) => (
        <>
          {children(errors)}
          <Field
            label="确认经过"
            hint="什么时间、谁、用什么方式答复的。只有工作室能看到。"
            error={errors.note}
            required
          >
            {(control) => <Textarea {...control} name="note" maxLength={500} />}
          </Field>
          <Field
            label="凭证"
            hint="签字的扫描件，或聊天记录截图。"
            error={errors.fileIds}
            group
            required
          >
            {(control) => (
              <div role="group" {...control}>
                <FileUploader scene="contractVoucher" onFinished={setFileIds} />
              </div>
            )}
          </Field>
        </>
      )}
    </FormDialog>
  );
}
