"use client";

import { Money } from "@/components/business/money";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { quoteActionSchema, quoteRejectSchema } from "@/modules/quote/client";
import { FormDialog } from "../../../_components/form-dialog";
import { PaymentList } from "../../../_components/quote-content";
import { acceptQuoteAction, rejectQuoteAction } from "../actions";

/** 接受或拒绝报价。接受前再次列出总价、付款节点和修改次数（handoff 10.3）。 */
export function AnswerQuote({
  quoteId,
  version,
  versionNumber,
  total,
  paymentMilestones,
  includedRevisions,
}: {
  quoteId: string;
  version: number;
  versionNumber: number;
  total: number;
  paymentMilestones: ReadonlyArray<{ name: string; percent: number; amount: number }>;
  includedRevisions: number;
}) {
  const extra = { quoteId, version };
  return (
    <div className="flex flex-wrap gap-3">
      <FormDialog
        trigger={<Button>接受报价</Button>}
        title={`接受第 ${versionNumber} 版报价`}
        description="请核对下面的内容。接受后项目会立即建立，不能撤回。"
        schema={quoteActionSchema}
        action={acceptQuoteAction}
        extra={extra}
        submitLabel="确认接受"
      >
        {() => (
          <div className="grid gap-4 rounded-control border border-border bg-surface p-4">
            <p className="flex items-baseline justify-between gap-4 font-medium text-heading">
              总额 <Money fen={total} className="text-h3 font-semibold" />
            </p>
            <PaymentList milestones={paymentMilestones} />
            <p className="flex items-baseline justify-between gap-4">
              每项成果包含的修改次数
              <span className="text-heading tabular-nums">{includedRevisions} 次</span>
            </p>
          </div>
        )}
      </FormDialog>
      <FormDialog
        trigger={<Button variant="secondary">不接受</Button>}
        title="不接受这份报价"
        description="请告诉我们原因，方便我们调整后重新报价。"
        schema={quoteRejectSchema}
        action={rejectQuoteAction}
        extra={extra}
        submitLabel="提交"
      >
        {(errors) => (
          <Field label="原因" error={errors.reason} required>
            {(control) => <Textarea {...control} name="reason" maxLength={500} />}
          </Field>
        )}
      </FormDialog>
    </div>
  );
}
