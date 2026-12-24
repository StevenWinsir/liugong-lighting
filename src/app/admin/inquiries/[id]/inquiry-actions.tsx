"use client";

import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { orThrow } from "@/components/form/action-result";
import { FormFailure } from "@/components/form/form-failure";
import { optionsOf, type Option } from "@/components/form/options";
import { useActionForm } from "@/components/form/use-action-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { followUpMethods } from "@/config/business";
import { uploadPolicy } from "@/config/upload";
import {
  assignmentSchema,
  followUpSchema,
  isOpen,
  manualFollowUpMethods,
  reasonsFor,
  transitionSchema,
  type InquiryStatus,
} from "@/modules/inquiry/client";
import { FormDialog } from "../../../_components/form-dialog";
import {
  addFollowUpAction,
  assignInquiryAction,
  removeAttachmentAction,
  sendStatementAction,
  transitionInquiryAction,
} from "../actions";
import { z } from "zod";

type Target = { inquiryId: string; version: number };

/** 按钮写要做的事，不写状态名 */
function labelOf(from: InquiryStatus, to: InquiryStatus): string {
  if (to === "awaiting_info") return "请客户补充资料";
  if (to === "closed") return "关闭询单";
  if (to === "invalid") return "标为无效";
  if (from === "new") return "开始评估";
  return from === "awaiting_info" ? "资料已补齐" : "重新打开";
}

const descriptions: Partial<Record<InquiryStatus, string>> = {
  awaiting_info: "客户会收到邮件和站内通知，登录后就能补充。",
  closed: "关闭后不再提醒跟进。客户只会看到“已关闭”，看不到原因。",
  invalid: "用于垃圾信息、重复提交等。之后管理员可以重新打开。",
};

/** 变更状态。只显示当前用户能做的，服务端会再核对一次。 */
export function TransitionButtons({
  inquiryId,
  version,
  status,
  next,
  assigneeId,
  staff,
}: Target & {
  status: InquiryStatus;
  next: readonly InquiryStatus[];
  assigneeId: string | null;
  staff: readonly Option[];
}) {
  return next.map((to) => {
    const label = labelOf(status, to);
    const reasons = reasonsFor(status, to);
    const chooseAssignee = to === "evaluating" && status !== "awaiting_info";
    return (
      <FormDialog
        key={to}
        trigger={<Button variant={to === "evaluating" ? "primary" : "secondary"}>{label}</Button>}
        title={label}
        description={descriptions[to]}
        schema={transitionSchema}
        action={transitionInquiryAction}
        extra={{ inquiryId, version, from: status, to }}
        submitLabel={label}
      >
        {(errors) => (
          <>
            {chooseAssignee ? (
              <AssigneeField error={errors.assigneeId} value={assigneeId} staff={staff} />
            ) : null}
            {to === "awaiting_info" ? (
              <Field
                label="需要客户补充什么"
                hint="客户会看到这段话。"
                error={errors.missingInfo}
                required
              >
                {(control) => <Textarea {...control} name="missingInfo" maxLength={400} />}
              </Field>
            ) : null}
            {reasons ? (
              <Field label="原因" error={errors.reason} required>
                {(control) => <Select {...control} name="reason" options={optionsOf(reasons)} />}
              </Field>
            ) : null}
            <Field label="内部说明" error={errors.note}>
              {(control) => <Input {...control} name="note" maxLength={300} autoComplete="off" />}
            </Field>
          </>
        )}
      </FormDialog>
    );
  });
}

function AssigneeField({
  error,
  value,
  staff,
}: {
  error?: string;
  value: string | null;
  staff: readonly Option[];
}) {
  // 原负责人已停用时不预选，必须另选一位
  const current = staff.some((member) => member.value === value) ? value! : undefined;
  return (
    <Field label="负责人" hint="对方会收到站内通知。" error={error} required>
      {(control) => (
        <Select {...control} name="assigneeId" defaultValue={current} options={staff} />
      )}
    </Field>
  );
}

export function ChangeAssignee({
  inquiryId,
  version,
  assigneeId,
  staff,
}: Target & { assigneeId: string | null; staff: readonly Option[] }) {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" className="-mx-3 px-3 text-sm">
          更换<span className="sr-only">负责人</span>
        </Button>
      }
      title="更换负责人"
      schema={assignmentSchema}
      action={assignInquiryAction}
      extra={{ inquiryId, version }}
      submitLabel="更换负责人"
    >
      {(errors) => <AssigneeField error={errors.assigneeId} value={assigneeId} staff={staff} />}
    </FormDialog>
  );
}

const methods = optionsOf(followUpMethods).filter(({ value }) =>
  (manualFollowUpMethods as readonly string[]).includes(value),
);

/** 写跟进记录。成功后换一张空表单。 */
export function FollowUpForm({ inquiryId, status }: { inquiryId: string; status: InquiryStatus }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: followUpSchema,
    action: addFollowUpAction,
    extra: () => ({ inquiryId }),
  });
  return (
    <form {...formProps} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="跟进方式" error={errors.method} required>
          {(control) => <Select {...control} name="method" options={methods} />}
        </Field>
        {isOpen(status) ? (
          <Field label="下次跟进" error={errors.nextFollowUpOn}>
            {(control) => <DateInput {...control} name="nextFollowUpOn" />}
          </Field>
        ) : null}
      </div>
      <Field
        label="跟进内容"
        hint="只有工作室内部能看到。到了下次跟进日期，负责人会收到提醒。"
        error={errors.content}
        required
      >
        {(control) => <Textarea {...control} name="content" maxLength={2000} />}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps} variant="secondary" className="justify-self-start">
        保存跟进记录
      </Button>
    </form>
  );
}

/** 发送作品说明（R6-13）。发送前显示全文和收件人，避免发错。 */
export function SendStatement({
  inquiryId,
  email,
  statement,
}: {
  inquiryId: string;
  email: string;
  statement: { text: string; version: string };
}) {
  return (
    <FormDialog
      trigger={<Button variant="secondary">发送作品说明</Button>}
      title="发送作品说明"
      description={`以邮件发送到 ${email}，并记入跟进记录。`}
      schema={z.unknown()}
      action={sendStatementAction}
      extra={{ inquiryId }}
      submitLabel="发送邮件"
    >
      {() => (
        <div
          role="region"
          aria-label="作品说明全文"
          tabIndex={0}
          className="max-h-60 overflow-y-auto rounded-control border border-border bg-surface p-4 text-sm whitespace-pre-line"
        >
          {statement.text}
        </div>
      )}
    </FormDialog>
  );
}

export function RemoveAttachment({
  inquiryId,
  fileId,
  name,
}: {
  inquiryId: string;
  fileId: string;
  name: string;
}) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          移除<span className="sr-only">：{name}</span>
        </Button>
      }
      title={`移除“${name}”？`}
      consequence={`客户也不能再看到它。文件会再保留 ${uploadPolicy.deletedFileRetentionDays} 天，之后彻底清除。`}
      actionLabel="移除附件"
      onConfirm={() => orThrow(removeAttachmentAction({ inquiryId, fileId }))}
    />
  );
}
