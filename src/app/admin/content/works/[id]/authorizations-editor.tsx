"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useSave } from "@/components/form/use-save";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { messages } from "@/config/messages";
import { fileHref } from "@/config/routes";
import { workAuthorizationsSchema } from "@/modules/content/client";
import { FileUploader } from "../../../../_components/file-uploader";
import { saveWorkAuthorizationsAction } from "../../actions";
import { TakenDownNotice } from "./taken-down-notice";

type Draft = {
  licensor: string;
  scope: string;
  validFrom: string;
  validUntil: string;
  fileId: string | null;
  fileName: string | null;
};
const blank: Draft = {
  licensor: "",
  scope: "",
  validFrom: "",
  validUntil: "",
  fileId: null,
  fileName: null,
};

/** 真实项目的展示授权。到期后官网自动停止展示这个作品。 */
export function AuthorizationsEditor({
  workId,
  version,
  initial,
}: {
  workId: string;
  version: number;
  initial: Draft[];
}) {
  // key 只在本页使用，删除中间一条后其余的上传状态不串
  const [items, setItems] = useState(() => initial.map((draft, key) => ({ key, draft })));
  const [nextKey, setNextKey] = useState(initial.length);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ takenDown: string[] }>();
  const { failure, setFailure, save, buttonProps } = useSave(saveWorkAuthorizationsAction, setResult);

  const change = (key: number, patch: Partial<Draft>) => {
    setItems((current) =>
      current.map((item) =>
        item.key === key ? { key, draft: { ...item.draft, ...patch } } : item,
      ),
    );
    setErrors({});
    setResult(undefined);
  };

  function submit() {
    const input = {
      workId,
      version,
      authorizations: items.map(({ draft: { licensor, scope, validFrom, validUntil, fileId } }) => ({
        licensor,
        scope,
        validFrom,
        validUntil: validUntil || undefined,
        fileId,
      })),
    };
    const parsed = workAuthorizationsSchema.safeParse(input);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const { path, message } of parsed.error.issues) found[path.slice(1).join(".")] ??= message;
      setErrors(found);
      setFailure({ ok: false, message: messages.checkForm });
      return;
    }
    save(input);
  }

  return (
    <div className="grid gap-6">
      {items.length > 0 ? (
        <ol aria-label="授权记录" className="grid gap-4">
          {items.map(({ key, draft }, index) => {
            const errorOf = (name: string) => errors[`${index}.${name}`];
            return (
              <li key={key} className="grid gap-5 rounded-control border border-border p-4">
                <div className="grid items-start gap-5 sm:grid-cols-2">
                  <Field label="授权方" error={errorOf("licensor")} required>
                    {(control) => (
                      <Input
                        {...control}
                        value={draft.licensor}
                        autoComplete="off"
                        onChange={(event) => change(key, { licensor: event.target.value })}
                      />
                    )}
                  </Field>
                  <Field
                    label="授权范围"
                    hint="例如：官网展示效果图和图纸，可以公开项目名称，不公开客户名称。"
                    error={errorOf("scope")}
                    required
                    className="sm:col-span-2"
                  >
                    {(control) => (
                      <Textarea
                        {...control}
                        value={draft.scope}
                        onChange={(event) => change(key, { scope: event.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="开始日期" error={errorOf("validFrom")} required>
                    {(control) => (
                      <DateInput
                        {...control}
                        value={draft.validFrom}
                        onChange={(event) => change(key, { validFrom: event.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="结束日期" hint="不填表示长期有效。" error={errorOf("validUntil")}>
                    {(control) => (
                      <DateInput
                        {...control}
                        value={draft.validUntil}
                        onChange={(event) => change(key, { validUntil: event.target.value })}
                      />
                    )}
                  </Field>
                </div>
                <div>
                  <p className="font-medium text-heading">
                    授权文件<span className="font-normal text-muted">（选填，不对外公开）</span>
                  </p>
                  {draft.fileId ? (
                    <a
                      href={fileHref.download(draft.fileId)}
                      className="inline-flex min-h-11 items-center break-all text-link underline underline-offset-4"
                    >
                      {draft.fileName}
                    </a>
                  ) : null}
                  <div className="mt-2">
                    <FileUploader
                      scene="contractVoucher"
                      onFinished={(fileIds, uploads) => {
                        const fileId = fileIds.at(-1);
                        if (!fileId) return;
                        const fileName =
                          uploads.find((item) => item.fileId === fileId)?.name ?? "授权文件";
                        change(key, { fileId, fileName });
                      }}
                    />
                  </div>
                </div>
                <Button
                  variant="ghost"
                  className="-ml-3 justify-self-start px-3 text-sm text-danger"
                  onClick={() => {
                    setItems(items.filter((item) => item.key !== key));
                    setResult(undefined);
                  }}
                >
                  删除这条授权
                </Button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p>还没有授权记录。没有在有效期内的授权，真实项目不能发布。</p>
      )}
      <Button
        variant="secondary"
        className="justify-self-start"
        onClick={() => {
          setItems([...items, { key: nextKey, draft: blank }]);
          setNextKey(nextKey + 1);
          setResult(undefined);
        }}
      >
        <Plus aria-hidden className="size-5" />
        添加授权
      </Button>
      <FormFailure failure={failure} />
      {result ? (
        <>
          <Alert tone="success" title="授权记录已保存" />
          <TakenDownNotice reasons={result.takenDown} />
        </>
      ) : null}
      <Button {...buttonProps} className="justify-self-start" onClick={submit}>
        保存授权记录
      </Button>
    </div>
  );
}
