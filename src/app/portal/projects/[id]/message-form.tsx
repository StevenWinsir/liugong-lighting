"use client";

import { useRef } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { messageSchema } from "@/modules/project/client";
import { postMessageAction } from "../actions";

export function MessageForm({ projectId }: { projectId: string }) {
  const content = useRef<HTMLTextAreaElement>(null);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: messageSchema,
    action: postMessageAction,
    extra: () => ({ projectId }),
    onSuccess: () => {
      if (content.current) content.current.value = "";
    },
  });
  return (
    <form {...formProps} className="grid gap-4">
      <Field
        label="给工作室留言"
        hint="对成果的修改意见，请到对应的成果里提出，方便逐条处理。"
        error={errors.content}
        required
      >
        {(control) => <Textarea {...control} ref={content} name="content" maxLength={2000} />}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps} variant="secondary" className="justify-self-start">
        发送留言
      </Button>
    </form>
  );
}
