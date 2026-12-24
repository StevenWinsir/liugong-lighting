"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Money } from "@/components/business/money";
import { FormFailure } from "@/components/form/form-failure";
import { useSave } from "@/components/form/use-save";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { focusFirstError } from "@/components/ui/focus-first-error";
import { Input, Textarea } from "@/components/ui/input";
import { quoteUnits } from "@/config/business";
import { quoteLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import { adminQuoteHref } from "@/config/routes";
import {
  calculateTotals,
  itemAmount,
  parseDecimal,
  quoteDraftSchema,
  splitPayments,
} from "@/modules/quote/client";
import { Panel } from "../../../../_components/panel";
import { saveQuoteAction } from "../../actions";

type Item = { name: string; description: string; quantity: string; unit: string; unitPrice: string };
type Milestone = { name: string; percent: string };
type Draft = {
  title: string;
  recipient: string;
  items: Item[];
  discount: string;
  taxRate: string;
  paymentMilestones: Milestone[];
  includedRevisions: string;
  validDays: string;
  schedule: string;
  notes: string;
  internalNote: string;
};
type TextKey = Exclude<keyof Draft, "items" | "paymentMilestones">;

/** 增减、排序时靠它认出是哪一行，不会提交 */
type Keyed<T> = T & { key: number };
const withKeys = <T,>(rows: readonly T[]): Keyed<T>[] =>
  rows.map((row, key) => ({ ...row, key }));

/** 空着的金额按 0 提交：优惠可以不填；单价没填能存草稿，发送前会提醒 */
const orZero = (text: string) => text.trim() || "0";
const EMPTY_ITEM: Item = { name: "", description: "", quantity: "1", unit: "项", unitPrice: "" };

/** 报价编制（R7-01）。页面上的金额只供参考，保存时由服务端按明细重新计算。 */
export function QuoteEditor({
  quoteId,
  version,
  initial,
}: {
  quoteId: string;
  version: number;
  initial: Draft;
}) {
  const router = useRouter();
  const form = useRef<HTMLDivElement>(null);
  const nextKey = useRef(1000);
  const [draft, setDraft] = useState(initial);
  const [items, setItems] = useState(() => withKeys(initial.items));
  const [milestones, setMilestones] = useState(() => withKeys(initial.paymentMilestones));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { failure, setFailure, save, buttonProps } = useSave(saveQuoteAction, () =>
    router.push(adminQuoteHref(quoteId)),
  );
  useEffect(() => {
    if (Object.keys(errors).length > 0 && form.current) focusFirstError(form.current);
  }, [errors]);

  const input = {
    quoteId,
    version,
    ...draft,
    discount: orZero(draft.discount),
    items: items.map(({ name, description, quantity, unit, unitPrice }) => ({
      ...{ name, description, quantity, unit },
      unitPrice: orZero(unitPrice),
    })),
    paymentMilestones: milestones.map(({ name, percent }) => ({ name, percent })),
  };

  function submit() {
    const parsed = quoteDraftSchema.safeParse(input);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const { path, message } of parsed.error.issues) found[path.join(".")] ??= message;
      setErrors(found);
      setFailure({ ok: false, message: messages.checkForm });
      return;
    }
    setErrors({});
    save(input);
  }

  const text = (key: TextKey) => ({
    value: draft[key],
    onChange: (event: { target: { value: string } }) =>
      setDraft({ ...draft, [key]: event.target.value }),
  });
  const amounts = previewOf(input);

  return (
    <div ref={form} className="grid grid-cols-1 gap-6">
      <Panel title="基本信息">
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field label="项目名称" error={errors.title} required>
            {(control) => <Input {...control} {...text("title")} maxLength={100} />}
          </Field>
          <Field label="客户名称" hint="显示在报价单抬头。" error={errors.recipient} required>
            {(control) => <Input {...control} {...text("recipient")} maxLength={100} />}
          </Field>
        </div>
      </Panel>

      <Panel title="明细">
        <datalist id="quote-units">
          {quoteUnits.map((unit) => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
        <ol aria-label="报价明细" className="grid gap-4">
          {items.map((item, index) => (
            <ItemRow
              key={item.key}
              item={item}
              index={index}
              count={items.length}
              amount={amounts.items[index] ?? null}
              errorOf={(name) => errors[`items.${index}.${name}`]}
              onChange={(patch) =>
                setItems(items.map((row, i) => (i === index ? { ...row, ...patch } : row)))
              }
              onMove={(step) => {
                const next = [...items];
                const [row] = next.splice(index, 1);
                next.splice(index + step, 0, row!);
                setItems(next);
              }}
              onRemove={() => setItems(items.filter((_, i) => i !== index))}
            />
          ))}
        </ol>
        {errors.items ? <p className="mt-3 text-sm text-danger">{errors.items}</p> : null}
        <Button
          variant="secondary"
          className="mt-4"
          disabled={items.length >= quoteLimits.maxItems}
          onClick={() => setItems([...items, { ...EMPTY_ITEM, key: nextKey.current++ }])}
        >
          <Plus aria-hidden className="size-5" />
          增加一项
        </Button>
        <div className="mt-6 grid items-start gap-5 border-t border-border pt-6 sm:grid-cols-2">
          <Field label="优惠" hint="直接减去的金额，单位元。" error={errors.discount}>
            {(control) => (
              <Input {...control} {...text("discount")} inputMode="decimal" autoComplete="off" />
            )}
          </Field>
          <Field
            label="税率"
            hint="百分数，例如 6。不含税填 0。发送前必须填写。"
            error={errors.taxRate}
          >
            {(control) => (
              <Input {...control} {...text("taxRate")} inputMode="decimal" autoComplete="off" />
            )}
          </Field>
        </div>
        <dl aria-label="合计" className="mt-6 ml-auto grid max-w-sm gap-2">
          <Line label="小计" fen={amounts.totals?.subtotal} />
          <Line label="税额" fen={amounts.totals?.tax} />
          <Line label="总额" fen={amounts.totals?.total} strong />
        </dl>
      </Panel>

      <Panel title="付款节点">
        <ol aria-label="付款节点" className="grid gap-4">
          {milestones.map((milestone, index) => {
            const change = (patch: Partial<Milestone>) =>
              setMilestones(milestones.map((row, i) => (i === index ? { ...row, ...patch } : row)));
            const amount = amounts.payments?.[index]?.amount;
            return (
              <li
                key={milestone.key}
                className="grid grid-cols-[minmax(0,1fr)_6rem] items-start gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_auto]"
              >
                <Field
                  label={`节点 ${index + 1}`}
                  error={errors[`paymentMilestones.${index}.name`]}
                  required
                >
                  {(control) => (
                    <Input
                      {...control}
                      value={milestone.name}
                      onChange={(event) => change({ name: event.target.value })}
                      maxLength={30}
                    />
                  )}
                </Field>
                <Field
                  label="比例 %"
                  error={errors[`paymentMilestones.${index}.percent`]}
                  required
                >
                  {(control) => (
                    <Input
                      {...control}
                      value={milestone.percent}
                      onChange={(event) => change({ percent: event.target.value })}
                      inputMode="numeric"
                      autoComplete="off"
                    />
                  )}
                </Field>
                <p className="self-end py-2.5 sm:text-right">
                  {amount === undefined ? "—" : <Money fen={amount} />}
                </p>
                <Button
                  variant="ghost"
                  size="icon"
                  className="justify-self-end sm:mt-8"
                  disabled={milestones.length === 1}
                  onClick={() => setMilestones(milestones.filter((_, i) => i !== index))}
                >
                  <Trash2 aria-hidden className="size-5" />
                  <span className="sr-only">删除节点 {index + 1}</span>
                </Button>
              </li>
            );
          })}
        </ol>
        {errors.paymentMilestones ? (
          <p className="mt-3 text-sm text-danger">{errors.paymentMilestones}</p>
        ) : null}
        <Button
          variant="secondary"
          className="mt-4"
          disabled={milestones.length >= quoteLimits.maxMilestones}
          onClick={() =>
            setMilestones([...milestones, { name: "", percent: "", key: nextKey.current++ }])
          }
        >
          <Plus aria-hidden className="size-5" />
          增加节点
        </Button>
      </Panel>

      <Panel title="约定">
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field
            label="包含的修改次数"
            hint="每项成果客户可以提出修改的次数。"
            error={errors.includedRevisions}
            required
          >
            {(control) => (
              <Input {...control} {...text("includedRevisions")} inputMode="numeric" />
            )}
          </Field>
          <Field label="有效天数" hint="从发送当天算起。" error={errors.validDays} required>
            {(control) => <Input {...control} {...text("validDays")} inputMode="numeric" />}
          </Field>
          <Field
            label="时间安排"
            hint="什么时候开始、各阶段多久。发送前必须填写。"
            error={errors.schedule}
            className="sm:col-span-2"
          >
            {(control) => <Textarea {...control} {...text("schedule")} maxLength={1000} />}
          </Field>
          <Field label="说明" hint="客户会看到。" error={errors.notes} className="sm:col-span-2">
            {(control) => <Textarea {...control} {...text("notes")} maxLength={3000} />}
          </Field>
          <Field
            label="内部备注"
            hint="只有工作室内部能看到，不会出现在报价单里。"
            error={errors.internalNote}
            className="sm:col-span-2"
          >
            {(control) => <Textarea {...control} {...text("internalNote")} maxLength={1000} />}
          </Field>
        </div>
      </Panel>

      <div className="grid gap-4">
        <FormFailure failure={failure} />
        {amounts.totals ? null : (
          <Alert tone="warning" title="有数字没有填对，暂时算不出总额" />
        )}
        <div className="flex flex-wrap gap-3">
          <Button {...buttonProps} onClick={submit}>
            保存报价
          </Button>
          <Button asChild variant="ghost">
            <Link href={adminQuoteHref(quoteId)}>不保存，返回</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

/** 按正在填写的内容即时算出金额；有数字还没填对时，那一项显示横线。 */
function previewOf(input: {
  items: readonly Item[];
  discount: string;
  taxRate: string;
  paymentMilestones: readonly Milestone[];
}) {
  const parsed = input.items.map(({ quantity, unitPrice }) => {
    const row = { quantity: parseDecimal(quantity, 2), unitPrice: parseDecimal(unitPrice, 2) };
    return row.quantity === null || row.unitPrice === null
      ? null
      : { quantity: row.quantity, unitPrice: row.unitPrice };
  });
  const amounts = parsed.map((row) => row && itemAmount(row));
  const discount = parseDecimal(input.discount, 2);
  const taxRate = parseDecimal(orZero(input.taxRate), 2);
  const complete = parsed.filter((row) => row !== null);
  if (complete.length < parsed.length || discount === null || taxRate === null) {
    return { items: amounts, totals: null, payments: null };
  }
  const totals = calculateTotals({ items: complete, discount, taxRate });
  const milestones = input.paymentMilestones.map(({ percent }) => ({ percent: Number(percent) }));
  const isWhole = milestones.every(({ percent }) => Number.isInteger(percent) && percent > 0);
  return {
    items: amounts,
    totals: totals.total < 0 ? null : totals,
    payments:
      isWhole && totals.total >= 0 && milestones.reduce((sum, { percent }) => sum + percent, 0) === 100
        ? splitPayments(totals.total, milestones)
        : null,
  };
}

function Line({ label, fen, strong }: { label: string; fen?: number; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={strong ? "font-medium text-heading" : undefined}>{label}</dt>
      <dd>
        {fen === undefined ? "—" : <Money fen={fen} className={strong ? "text-h3" : undefined} />}
      </dd>
    </div>
  );
}

function ItemRow({
  item,
  index,
  count,
  amount,
  errorOf,
  onChange,
  onMove,
  onRemove,
}: {
  item: Item;
  index: number;
  count: number;
  amount: number | null;
  errorOf: (name: keyof Item) => string | undefined;
  onChange: (patch: Partial<Item>) => void;
  onMove: (step: -1 | 1) => void;
  onRemove: () => void;
}) {
  const label = `第 ${index + 1} 项`;
  const bind = (key: keyof Item) => ({
    value: item[key],
    onChange: (event: { target: { value: string } }) => onChange({ [key]: event.target.value }),
  });
  return (
    <li aria-label={label} className="rounded-card border border-border p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="font-medium text-heading">{label}</p>
        <div className="flex">
          <Button variant="ghost" size="icon" disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowUp aria-hidden className="size-5" />
            <span className="sr-only">{label}上移</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            <ArrowDown aria-hidden className="size-5" />
            <span className="sr-only">{label}下移</span>
          </Button>
          <Button variant="ghost" size="icon" disabled={count === 1} onClick={onRemove}>
            <Trash2 aria-hidden className="size-5" />
            <span className="sr-only">删除{label}</span>
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_6rem_6rem_9rem_9rem]">
        <Field
          label="名称"
          error={errorOf("name")}
          className="col-span-2 lg:col-span-1"
          required
        >
          {(control) => <Input {...control} {...bind("name")} maxLength={100} />}
        </Field>
        <Field label="数量" error={errorOf("quantity")} required>
          {(control) => (
            <Input {...control} {...bind("quantity")} inputMode="decimal" autoComplete="off" />
          )}
        </Field>
        <Field label="单位" error={errorOf("unit")} required>
          {(control) => <Input {...control} {...bind("unit")} list="quote-units" maxLength={20} />}
        </Field>
        <Field label="单价（元）" error={errorOf("unitPrice")} required>
          {(control) => (
            <Input {...control} {...bind("unitPrice")} inputMode="decimal" autoComplete="off" />
          )}
        </Field>
        <div className="grid gap-2">
          <p className="leading-6 font-medium text-heading lg:text-right">金额</p>
          <p className="py-2.5 lg:text-right">{amount === null ? "—" : <Money fen={amount} />}</p>
        </div>
      </div>
      <Field label="说明" error={errorOf("description")} className="mt-4">
        {(control) => (
          <Textarea {...control} {...bind("description")} rows={2} className="min-h-0" maxLength={1000} />
        )}
      </Field>
    </li>
  );
}
