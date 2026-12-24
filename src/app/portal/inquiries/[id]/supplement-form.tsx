"use client";

import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { supplementSchema } from "@/modules/inquiry/client";
import { AttachmentUploader } from "../../../_components/attachment-uploader";
import { supplementAction } from "./actions";

/** 客户补充资料：先传文件、再写说明，提交后需求回到评估中（R6-08）。 */
export function SupplementForm({ inquiryId }: { inquiryId: string }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: supplementSchema,
    action: supplementAction,
    extra: () => ({ inquiryId }),
  });
  return (
    <div className="grid gap-6">
      <AttachmentUploader target={{ inquiryId, permit: false }} />
      <form {...formProps} className="grid gap-5">
        <Field label="补充说明" hint="上传文件和写说明，至少有一样。" error={errors.message}>
          {(control) => <Textarea {...control} name="message" maxLength={400} />}
        </Field>
        <FormFailure failure={failure} />
        <Button {...submitProps} className="justify-self-start">
          提交补充资料
        </Button>
      </form>
    </div>
  );
}
