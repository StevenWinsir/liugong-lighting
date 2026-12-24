"use client";

import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { workScoreItems, workScoreRange } from "@/config/business";
import { workScoreFormSchema } from "@/modules/content/client";
import { addWorkScoreAction } from "../../actions";
import { TakenDownNotice } from "./taken-down-notice";

/** 每项看什么，摘自 handoff 9.10 */
const hints: Record<keyof typeof workScoreItems, string> = {
  rendering: "光色、尺度和环境真实可信。",
  logic: "手法与业主关心的问题对应。",
  drawings: "图纸齐全，施工人员看图能明白怎么装。",
  consistency: "四图一致，数量、编号、参数没有矛盾。",
  standards: "规范为现行版本，计算有条件、有结论。",
  layout: "方案册与图框统一，标志、字体、配色一致。",
  legal: "没有虚构业绩和夸大用语，素材授权齐全。",
};
const { min, max, passing } = workScoreRange;
const points = Array.from({ length: max - min + 1 }, (_, index) => {
  const value = String(max - index);
  return { value, label: `${value} 分` };
});

export function ScoreForm({ workId, version }: { workId: string; version: number }) {
  const [result, setResult] = useState<{ takenDown: string[] }>();
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: workScoreFormSchema,
    action: addWorkScoreAction,
    extra: () => ({ workId, version }),
    onSuccess: setResult,
  });
  return (
    <form {...formProps} onChange={() => setResult(undefined)} className="grid gap-5">
      <p>
        每项 {min} 至 {max} 分，任何一项低于 {passing} 分不能发布。每次评分都会留下记录，以最新一次为准。
      </p>
      <div className="grid items-start gap-5 sm:grid-cols-2">
        {Object.entries(workScoreItems).map(([key, label]) => (
          <Field
            key={key}
            label={label}
            hint={hints[key as keyof typeof workScoreItems]}
            error={errors[key]}
            required
          >
            {(control) => <Select {...control} name={key} options={points} />}
          </Field>
        ))}
        <Field label="评分意见" error={errors.comment} className="sm:col-span-2">
          {(control) => <Textarea {...control} name="comment" maxLength={2000} />}
        </Field>
      </div>
      <FormFailure failure={failure} />
      {result ? (
        <>
          <Alert tone="success" title="评分已保存" />
          <TakenDownNotice reasons={result.takenDown} />
        </>
      ) : null}
      <Button {...submitProps} className="justify-self-start">
        保存评分
      </Button>
    </form>
  );
}
