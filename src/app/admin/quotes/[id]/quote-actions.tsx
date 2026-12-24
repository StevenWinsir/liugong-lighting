"use client";

import { formatFen } from "@/components/business/format-fen";
import { Button } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { offlineAnswerSchema, quoteActionSchema } from "@/modules/quote/client";
import { FormDialog } from "../../../_components/form-dialog";
import { OfflineDialog } from "../../../_components/offline-dialog";
import { offlineAnswerAction, sendQuoteAction, voidQuoteAction } from "../actions";

type Target = { quoteId: string; version: number };

/** 发送前再看一眼金额和有效期，发送后不能修改。 */
export function SendQuote({
  quoteId,
  version,
  versionNumber,
  total,
  validDays,
  reachable,
}: Target & { versionNumber: number; total: number; validDays: number; reachable: boolean }) {
  return (
    <FormDialog
      trigger={<Button>发送给客户</Button>}
      title={`发送第 ${versionNumber} 版报价`}
      description={
        reachable
          ? "客户会收到邮件和站内通知。发送后内容锁定，需要调整时只能新建版本。"
          : "客户没有留邮箱，也没有登录过，不会收到通知。发送后请下载 PDF 自行发给客户。内容会锁定，需要调整时只能新建版本。"
      }
      schema={quoteActionSchema}
      action={sendQuoteAction}
      extra={{ quoteId, version }}
      submitLabel="确认发送"
    >
      {() => (
        <ul className="grid list-disc gap-1 pl-5 text-heading">
          <li>总额 {formatFen(total)}</li>
          <li>有效期 {validDays} 天，从今天算起</li>
          <li>附上当前的作品说明全文</li>
          {versionNumber > 1 ? <li>之前发出、还没有成交的版本会停用</li> : null}
        </ul>
      )}
    </FormDialog>
  );
}

export function VoidQuote({ quoteId, version }: Target) {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" className="text-danger">
          作废草稿
        </Button>
      }
      title="作废这份草稿？"
      description="作废后不能恢复，也不能再编辑。已经发送给客户的版本不受影响。"
      schema={quoteActionSchema}
      action={voidQuoteAction}
      extra={{ quoteId, version }}
      submitLabel="作废草稿"
    />
  );
}

export function OfflineAnswer({ quoteId, version }: Target) {
  return (
    <OfflineDialog
      schema={offlineAnswerSchema}
      action={offlineAnswerAction}
      extra={{ quoteId, version }}
    >
      {(errors) => (
        <Field label="客户的答复" error={errors.answer} group required>
          {(control) => (
            <RadioGroup
              {...control}
              name="answer"
              options={[
                { value: "accepted", label: "接受报价，登记后自动建立项目" },
                { value: "rejected", label: "不接受" },
              ]}
            />
          )}
        </Field>
      )}
    </OfflineDialog>
  );
}
