"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useSave } from "@/components/form/use-save";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { focusFirstError } from "@/components/ui/focus-first-error";
import { DateInput, Input } from "@/components/ui/input";
import { parseDecimal } from "@/config/decimal";
import { financeLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import { formatFen } from "@/config/money";
import { adminProjectFinanceHref } from "@/config/routes";
import { contractSchema, planDifference } from "@/modules/finance/client";
import { FileUploader } from "../../../../../_components/file-uploader";
import { Panel } from "../../../../../_components/panel";
import { saveContractAction } from "../actions";

type Plan = { id: string; name: string; amount: string; condition: string; dueOn: string };
type Row = Plan & { key: number };

/** 登记或修改合同，连同收款节点。合计随时显示，与合同金额不一致时不能保存（R8-T1）。 */
export function ContractEditor({
  projectId,
  version,
  initial,
}: {
  projectId: string;
  version: number;
  initial: { number: string; amount: string; signedOn: string; plans: Plan[] };
}) {
  const router = useRouter();
  const form = useRef<HTMLDivElement>(null);
  const nextKey = useRef(1000);
  const [number, setNumber] = useState(initial.number);
  const [amount, setAmount] = useState(initial.amount);
  const [signedOn, setSignedOn] = useState(initial.signedOn);
  const [plans, setPlans] = useState<Row[]>(() => initial.plans.map((plan, key) => ({ ...plan, key })));
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { failure, setFailure, save, buttonProps } = useSave(saveContractAction, () =>
    router.push(adminProjectFinanceHref(projectId)),
  );
  useEffect(() => {
    if (Object.keys(errors).length > 0 && form.current) focusFirstError(form.current);
  }, [errors]);

  const input = {
    projectId,
    version,
    number,
    amount,
    signedOn,
    plans: plans.map(({ id, name, amount, condition, dueOn }) => ({ id, name, amount, condition, dueOn })),
    fileIds,
  };
  function submit() {
    if (uploading) return setFailure({ ok: false, message: messages.uploadPending });
    const parsed = contractSchema.safeParse(input);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const { path, message } of parsed.error.issues) found[path.join(".")] ??= message;
      setErrors(found);
      setFailure({ ok: false, message: found.plans ?? messages.checkForm });
      return;
    }
    setErrors({});
    save(input);
  }

  const total = parseDecimal(amount, 2);
  const amounts = plans.map((plan) => parseDecimal(plan.amount, 2) ?? 0);
  const difference = total === null ? null : planDifference(total, amounts.map((value) => ({ amount: value })));
  const change = (index: number, patch: Partial<Plan>) =>
    setPlans(plans.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div ref={form} className="grid max-w-5xl grid-cols-1 gap-6">
      <Panel title="合同信息">
        <div className="grid items-start gap-5 sm:grid-cols-3">
          <Field label="合同编号" hint="不填由系统编号。" error={errors.number}>
            {(control) => (
              <Input {...control} value={number} onChange={(event) => setNumber(event.target.value)} maxLength={60} />
            )}
          </Field>
          <Field label="合同金额（元）" hint="含税总额。" error={errors.amount} required>
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="tabular-nums"
              />
            )}
          </Field>
          <Field label="签署日期" hint="还没签可以先空着。" error={errors.signedOn}>
            {(control) => (
              <DateInput {...control} value={signedOn} onChange={(event) => setSignedOn(event.target.value)} />
            )}
          </Field>
        </div>
      </Panel>
      <Panel title="收款节点">
        <ol aria-label="收款节点" className="grid gap-4">
          {plans.map((plan, index) => {
            const errorOf = (name: keyof Plan) => errors[`plans.${index}.${name}`];
            return (
              <li key={plan.key} className="rounded-control border border-border p-4">
                <div className="flex min-h-11 items-center justify-between">
                  <p className="text-sm tabular-nums">
                    第 {index + 1} 个节点
                    {total && amounts[index] ? ` · 占 ${((amounts[index] / total) * 100).toFixed(1)}%` : ""}
                  </p>
                  {plans.length > 1 ? (
                    <Button
                      variant="ghost"
                      className="px-3 text-sm text-danger"
                      onClick={() => setPlans(plans.filter((_, i) => i !== index))}
                    >
                      <Trash2 aria-hidden className="size-4" />
                      删除<span className="sr-only">第 {index + 1} 个节点</span>
                    </Button>
                  ) : null}
                </div>
                <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="节点名称" error={errorOf("name")} required>
                    {(control) => (
                      <Input
                        {...control}
                        value={plan.name}
                        onChange={(event) => change(index, { name: event.target.value })}
                        maxLength={30}
                      />
                    )}
                  </Field>
                  <Field label="应收金额（元）" error={errorOf("amount")} required>
                    {(control) => (
                      <Input
                        {...control}
                        inputMode="decimal"
                        value={plan.amount}
                        onChange={(event) => change(index, { amount: event.target.value })}
                        className="tabular-nums"
                      />
                    )}
                  </Field>
                  <Field label="应收日期" error={errorOf("dueOn")}>
                    {(control) => (
                      <DateInput
                        {...control}
                        value={plan.dueOn}
                        onChange={(event) => change(index, { dueOn: event.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="应收条件" error={errorOf("condition")}>
                    {(control) => (
                      <Input
                        {...control}
                        value={plan.condition}
                        onChange={(event) => change(index, { condition: event.target.value })}
                        placeholder="例如 方案确认后 5 日内"
                        maxLength={200}
                      />
                    )}
                  </Field>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="secondary"
            disabled={plans.length >= financeLimits.maxPlans}
            onClick={() =>
              setPlans([...plans, { key: nextKey.current++, id: "", name: "", amount: "", condition: "", dueOn: "" }])
            }
          >
            <Plus aria-hidden className="size-5" />
            添加节点
          </Button>
          <p role="status" className="tabular-nums">
            节点合计 {formatFen(amounts.reduce((sum, value) => sum + value, 0))}
            {difference === null ? null : difference === 0 ? (
              <span className="text-success">，与合同金额一致</span>
            ) : (
              <span className="text-danger">
                ，比合同金额{difference > 0 ? "多" : "少"} {formatFen(Math.abs(difference))}
              </span>
            )}
          </p>
        </div>
        <p className="mt-3 text-sm">
          应收日期临近和逾期时，系统会提醒管理员。客户在项目页能看到节点、金额和日期。
        </p>
      </Panel>
      <Panel title="上传合同扫描件">
        <FileUploader scene="contractVoucher" onFinished={setFileIds} onPending={setUploading} />
        <p className="mt-3 text-sm">客户能在项目页下载。也可以先保存，签好以后再传。</p>
      </Panel>
      <FormFailure failure={failure} />
      {errors.plans ? <Alert tone="danger" title={errors.plans} /> : null}
      <div className="flex flex-wrap gap-3">
        <Button {...buttonProps} onClick={submit}>
          保存合同
        </Button>
        <Button asChild variant="ghost">
          <Link href={adminProjectFinanceHref(projectId)}>取消</Link>
        </Button>
      </div>
    </div>
  );
}
