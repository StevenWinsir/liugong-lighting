"use client";

import { useRef, useState } from "react";
import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { orThrow, type ActionResult } from "@/components/form/action-result";
import type { Option } from "@/components/form/options";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatDecimal } from "@/config/decimal";
import { messages } from "@/config/messages";
import { formatFen } from "@/config/money";
import {
  invoiceIssueSchema,
  invoiceSchema,
  invoiceVoidSchema,
  paymentSchema,
  reversalSchema,
} from "@/modules/finance/client";
import { finalReleaseSchema } from "@/modules/project/client";
import { FileUploader } from "../../../../_components/file-uploader";
import { FormDialog } from "../../../../_components/form-dialog";
import {
  createInvoiceAction,
  issueInvoiceAction,
  recordPaymentAction,
  releaseFinalsAction,
  removeContractFileAction,
  reversePaymentAction,
  revokeReleaseAction,
  voidInvoiceAction,
} from "./actions";

/**
 * 上传凭证或发票，把传好的文件编号交给表单。登记以后不能再补文件，
 * 所以还没传完时不提交，免得凭证悄悄丢掉。
 */
function useUpload(action: (input: unknown) => Promise<ActionResult<unknown>>) {
  const [fileIds, setFileIds] = useState<string[]>([]);
  const pending = useRef(false);
  return {
    fileIds,
    action: async (input: unknown): Promise<ActionResult<unknown>> =>
      pending.current ? { ok: false, message: messages.uploadPending } : action(input),
    uploader: (control: Record<string, unknown>) => (
      <div role="group" {...control}>
        <FileUploader
          scene="contractVoucher"
          onFinished={setFileIds}
          onPending={(value) => {
            pending.current = value;
          }}
        />
      </div>
    ),
  };
}

type Plan = { id: string; name: string; outstanding: number };

/** 登记一笔到账（R8-02）。 */
export function RecordPayment({ plans, payer, today }: { plans: readonly Plan[]; payer: string; today: string }) {
  // 同一次填写用同一个编号，双击或网络重试只登记一次；成功后换新的
  const [recordId, setRecordId] = useState(() => crypto.randomUUID());
  const { fileIds, action, uploader } = useUpload(async (input) => {
    const result = await recordPaymentAction(input);
    if (result.ok) setRecordId(crypto.randomUUID());
    return result;
  });
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const plan = plans.find(({ id }) => id === planId) ?? plans[0];
  const options: Option[] = plans.map(({ id, name, outstanding }) => ({
    value: id,
    label: `${name}（未收 ${formatFen(outstanding)}）`,
  }));
  return (
    <FormDialog
      trigger={<Button>登记收款</Button>}
      title="登记收款"
      description="登记后不能修改或删除，录错了要冲销后重新登记。客户会收到一封不含金额的通知。"
      schema={paymentSchema}
      action={action}
      extra={{ recordId, planId: plan?.id ?? "", fileIds }}
      submitLabel="登记"
    >
      {(errors) => (
        <>
          <Field label="收款节点" error={errors.planId} required>
            {(control) => <Select {...control} value={plan?.id} onValueChange={setPlanId} options={options} />}
          </Field>
          <Field label="实收金额（元）" hint="只到了一部分，就填实际到账的数。" error={errors.amount} required>
            {(control) => (
              <Input
                {...control}
                key={plan?.id}
                name="amount"
                inputMode="decimal"
                defaultValue={plan ? formatDecimal(plan.outstanding, 2) : ""}
              />
            )}
          </Field>
          <Field label="到账日期" error={errors.receivedOn} required>
            {(control) => <DateInput {...control} name="receivedOn" defaultValue={today} max={today} />}
          </Field>
          <Field label="付款方" error={errors.payer} required>
            {(control) => <Input {...control} name="payer" defaultValue={payer} maxLength={100} />}
          </Field>
          <Field label="备注" hint="只有管理员能看到。" error={errors.note}>
            {(control) => <Textarea {...control} name="note" maxLength={500} />}
          </Field>
          <Field label="凭证" hint="银行回单或到账截图，只有管理员能看到。" error={errors.fileIds} group>
            {(control) => uploader(control)}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function ReversePayment({ recordId, label }: { recordId: string; label: string }) {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          冲销<span className="sr-only">：{label}</span>
        </Button>
      }
      title="冲销这笔收款？"
      description={`${label}。会新增一条金额相反的记录，原来的记录保留。冲销后可以重新登记。`}
      schema={reversalSchema}
      action={reversePaymentAction}
      extra={{ recordId }}
      submitLabel="冲销"
    >
      {(errors) => (
        <Field label="冲销原因" hint="只有管理员能看到。" error={errors.reason} required>
          {(control) => <Textarea {...control} name="reason" maxLength={500} />}
        </Field>
      )}
    </FormDialog>
  );
}

export function RemoveScan({ projectId, fileId, name }: { projectId: string; fileId: string; name: string }) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          移除<span className="sr-only">：{name}</span>
        </Button>
      }
      title={`移除“${name}”？`}
      consequence="移除后客户也看不到这份扫描件。"
      actionLabel="移除扫描件"
      onConfirm={() => orThrow(removeContractFileAction({ projectId, fileId }))}
    />
  );
}

export function CreateInvoice({
  projectId,
  profile,
  rest,
}: {
  projectId: string;
  profile: { title: string; taxNumber: string } | null;
  /** 还没有开票的金额，单位为分 */
  rest: number;
}) {
  return (
    <FormDialog
      trigger={<Button variant="secondary">登记发票</Button>}
      title="登记要开的发票"
      description={
        profile
          ? "已带入客户填写的抬头和税号。开好以后再上传发票文件。"
          : "客户还没有填写开票信息，可以先向客户问清楚再填。"
      }
      schema={invoiceSchema}
      action={createInvoiceAction}
      extra={{ projectId }}
      submitLabel="登记"
    >
      {(errors) => (
        <>
          <Field label="发票抬头" error={errors.title} required>
            {(control) => <Input {...control} name="title" defaultValue={profile?.title} maxLength={100} />}
          </Field>
          <Field label="税号" error={errors.taxNumber} required>
            {(control) => <Input {...control} name="taxNumber" defaultValue={profile?.taxNumber} maxLength={20} />}
          </Field>
          <Field label="开票金额（元）" error={errors.amount} required>
            {(control) => (
              <Input {...control} name="amount" inputMode="decimal" defaultValue={formatDecimal(rest, 2)} />
            )}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function IssueInvoice({ invoiceId, title, today }: { invoiceId: string; title: string; today: string }) {
  const { fileIds, action, uploader } = useUpload(issueInvoiceAction);
  return (
    <FormDialog
      trigger={
        <Button variant="secondary" className="px-3 text-sm">
          登记已开具<span className="sr-only">：{title}</span>
        </Button>
      }
      title="登记已开具"
      description="登记后，客户可以在项目页下载这份发票。"
      schema={invoiceIssueSchema}
      action={action}
      extra={{ invoiceId, fileIds }}
      submitLabel="登记"
    >
      {(errors) => (
        <>
          <Field label="发票号码" error={errors.number} required>
            {(control) => <Input {...control} name="number" maxLength={60} />}
          </Field>
          <Field label="开票日期" error={errors.issuedOn} required>
            {(control) => <DateInput {...control} name="issuedOn" defaultValue={today} max={today} />}
          </Field>
          <Field label="发票文件" hint="只传一份，PDF 最好。" error={errors.fileIds} group required>
            {(control) => uploader(control)}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function VoidInvoice({ invoiceId, title }: { invoiceId: string; title: string }) {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          作废<span className="sr-only">：{title}</span>
        </Button>
      }
      title="作废这张发票？"
      description="作废或红冲后，客户不再看到它。记录保留，需要时重新登记一张。"
      schema={invoiceVoidSchema}
      action={voidInvoiceAction}
      extra={{ invoiceId }}
      submitLabel="作废发票"
    >
      {(errors) => (
        <Field label="作废原因" hint="只有管理员能看到。" error={errors.reason} required>
          {(control) => <Textarea {...control} name="reason" maxLength={500} />}
        </Field>
      )}
    </FormDialog>
  );
}

/** 没有结清时提前开放，或完结超过保留期后重新开放（R8-04、D7）。 */
export function ReleaseFinals({
  projectId,
  reopenUntil,
}: {
  projectId: string;
  /** 项目已完结时必填开放日期，这里给出建议的日子 */
  reopenUntil?: string;
}) {
  return (
    <FormDialog
      trigger={<Button variant="secondary">{reopenUntil ? "重新开放下载" : "提前放行"}</Button>}
      title={reopenUntil ? "重新开放下载" : "提前放行正式版"}
      description="只开放客户已经确认的成果；放行期间新确认的也一并开放。操作记入审计，客户会收到通知。"
      schema={finalReleaseSchema}
      action={releaseFinalsAction}
      extra={{ projectId }}
      submitLabel="放行"
    >
      {(errors) => (
        <>
          <Field label="放行理由" hint="只有管理员能看到。" error={errors.reason} required>
            {(control) => <Textarea {...control} name="reason" maxLength={500} />}
          </Field>
          <Field
            label="开放到哪天"
            hint={reopenUntil ? undefined : "不填就一直开放，直到您收回，或项目完结后超过保留期。"}
            error={errors.until}
            required={Boolean(reopenUntil)}
          >
            {(control) => <DateInput {...control} name="until" defaultValue={reopenUntil} />}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function RevokeRelease({ projectId, settled }: { projectId: string; settled: boolean }) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          收回放行
        </Button>
      }
      title="收回放行？"
      consequence={
        settled
          ? "款项已经结清，收回后客户仍可在保留期内下载。"
          : "收回后，客户要等款项结清才能下载正式版。已经下载过的文件无法收回。"
      }
      actionLabel="收回放行"
      onConfirm={() => orThrow(revokeReleaseAction({ projectId }))}
    />
  );
}
