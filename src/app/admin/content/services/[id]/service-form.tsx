"use client";

import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import type { ManagedService } from "@/modules/content";
import { serviceSchema } from "@/modules/content/client";
import { ServiceArticle } from "../../../../(site)/_components/service-article";
import { saveServiceAction } from "../../actions";

const linesOf = (value: string) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** 服务项的内容。预览用的是正在填写的内容，保存前就能看到效果。 */
export function ServiceForm({ service }: { service: ManagedService }) {
  const [published, setPublished] = useState(service.isPublished);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<Record<string, string>>();
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: serviceSchema,
    action: saveServiceAction,
    extra: () => ({ serviceId: service.id, revision: service.revision, isPublished: published }),
    onSuccess: () => setSaved(true),
  });
  const area = (
    name: "summary" | "body" | "receives" | "suitableFor" | "materials" | "duration",
    label: string,
    value: string,
    options: { required?: boolean; hint?: string } = {},
  ) => (
    <Field label={label} error={errors[name]} {...options}>
      {(control) => (
        <Textarea
          {...control}
          name={name}
          defaultValue={value}
          rows={name === "body" ? 12 : undefined}
        />
      )}
    </Field>
  );
  return (
    <>
      <form {...formProps} onChange={() => setSaved(false)} className="grid gap-5">
        <Field label="名称" error={errors.name} required>
          {(control) => (
            <Input {...control} name="name" autoComplete="off" defaultValue={service.name} />
          )}
        </Field>
        {area("summary", "一句话说明", service.summary, { required: true })}
        {area("body", "正文", service.body, {
          hint: "空一行分段；一行以“## ”开头是小标题，以“- ”开头是列表。",
        })}
        {area("receives", "您会拿到", service.receives.join("\n"), { hint: "每行一条。" })}
        {area("suitableFor", "适合这些情况", service.suitableFor.join("\n"), {
          hint: "每行一条。",
        })}
        {area("materials", "需要客户准备的资料", service.materials.join("\n"), {
          hint: "每行一条。",
        })}
        {area("duration", "需要多长时间", service.duration)}
        <Field label="排序" hint="数字小的排在前面。" error={errors.sortOrder} required>
          {(control) => (
            <Input
              {...control}
              name="sortOrder"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={service.sortOrder}
              className="max-w-40"
            />
          )}
        </Field>
        <Checkbox
          label="在官网显示"
          checked={published}
          onCheckedChange={(checked) => {
            setPublished(checked === true);
            setSaved(false);
          }}
        />
        <FormFailure failure={failure} />
        {saved ? <Alert tone="success" title="已保存，官网已更新" /> : null}
        <div className="flex flex-wrap gap-3">
          <Button {...submitProps}>保存服务项</Button>
          <Button
            variant="secondary"
            onClick={(event) => {
              const form = event.currentTarget.form!;
              setPreview(Object.fromEntries(new FormData(form)) as Record<string, string>);
            }}
          >
            预览
          </Button>
        </div>
      </form>
      <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && setPreview(undefined)}>
        {preview ? (
          <DialogContent
            title={preview.name || "预览"}
            description={preview.summary}
            className="max-w-4xl"
          >
            <ServiceArticle
              service={{
                body: preview.body ?? "",
                receives: linesOf(preview.receives ?? ""),
                suitableFor: linesOf(preview.suitableFor ?? ""),
                materials: linesOf(preview.materials ?? ""),
                duration: preview.duration ?? "",
              }}
            />
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
