"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { orThrow } from "@/components/form/action-result";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import type { ManagedFaq } from "@/modules/content";
import { faqSchema } from "@/modules/content/client";
import { FormDialog } from "../../../_components/form-dialog";
import { deleteFaqAction, saveFaqAction } from "../actions";

/** 新增或修改一条常见问题 */
export function FaqDialog({ faq, nextOrder }: { faq?: ManagedFaq; nextOrder: number }) {
  const [published, setPublished] = useState(faq?.isPublished ?? true);
  return (
    <FormDialog
      trigger={
        faq ? (
          <Button variant="ghost" className="px-3 text-sm">
            修改<span className="sr-only">：{faq.question}</span>
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden className="size-5" />
            新增问题
          </Button>
        )
      }
      title={faq ? "修改常见问题" : "新增常见问题"}
      schema={faqSchema}
      action={saveFaqAction}
      extra={{ faqId: faq?.id ?? null, revision: faq?.revision ?? null, isPublished: published }}
      submitLabel="保存问题"
    >
      {(errors) => (
        <>
          <Field label="问题" error={errors.question} required>
            {(control) => (
              <Input
                {...control}
                name="question"
                autoComplete="off"
                defaultValue={faq?.question}
              />
            )}
          </Field>
          <Field label="回答" error={errors.answer} required>
            {(control) => <Textarea {...control} name="answer" rows={6} defaultValue={faq?.answer} />}
          </Field>
          <Field label="排序" hint="数字小的排在前面。" error={errors.sortOrder} required>
            {(control) => (
              <Input
                {...control}
                name="sortOrder"
                inputMode="numeric"
                autoComplete="off"
                defaultValue={faq?.sortOrder ?? nextOrder}
              />
            )}
          </Field>
          <Checkbox
            label="在官网显示"
            checked={published}
            onCheckedChange={(checked) => setPublished(checked === true)}
          />
        </>
      )}
    </FormDialog>
  );
}

export function DeleteFaq({ id, question }: { id: string; question: string }) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          删除<span className="sr-only">：{question}</span>
        </Button>
      }
      title="删除这个问题？"
      consequence={`“${question}”会立即从官网和后台消失，不能恢复。只是暂时不显示的话，请改为不勾选“在官网显示”。`}
      actionLabel="删除问题"
      onConfirm={() => orThrow(deleteFaqAction({ faqId: id }))}
    />
  );
}
