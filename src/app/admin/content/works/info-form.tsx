"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { optionsOf } from "@/components/form/options";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { buildingTypes, workTypes } from "@/config/business";
import { adminWorkHref } from "@/config/routes";
import { workInfoSchema } from "@/modules/content/client";
import { saveWorkInfoAction } from "../actions";

type Texts = Partial<
  Record<
    | "title"
    | "slug"
    | "summary"
    | "body"
    | "scale"
    | "facadeMaterials"
    | "designScope"
    | "colorTemperature"
    | "location"
    | "clientName"
    | "buildingType",
    string | null
  >
>;
type Values = Texts & {
  type?: string;
  year?: number | null;
  sortOrder?: number;
  isFeatured?: boolean;
  designPoints?: readonly string[];
  scenes?: readonly string[];
  deliverableList?: readonly { name: string; count: number; unit: string }[];
};

/** 作品资料。新增时保存后进入编辑页，继续上传图片。 */
export function WorkInfoForm({
  work,
  values = {},
}: {
  /** 新增时为空 */
  work: { workId: string; version: number } | null;
  values?: Values;
}) {
  const router = useRouter();
  const [type, setType] = useState(values.type ?? "design_work");
  const [featured, setFeatured] = useState(values.isFeatured ?? false);
  const [saved, setSaved] = useState(false);
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: workInfoSchema,
    action: saveWorkInfoAction,
    extra: () => ({ work, type, featured }),
    onSuccess: ({ workId }) => (work ? setSaved(true) : router.push(adminWorkHref(workId))),
  });
  const text = (
    name: keyof Texts,
    label: string,
    options: { required?: boolean; hint?: string } = {},
  ) => (
    <Field label={label} error={errors[name]} {...options}>
      {(control) => (
        <Input {...control} name={name} autoComplete="off" defaultValue={values[name] ?? ""} />
      )}
    </Field>
  );
  const area = (
    name: "summary" | "body" | "designPoints" | "scenes" | "deliverables",
    label: string,
    value: string,
    options: { required?: boolean; hint?: string } = {},
  ) => (
    <Field label={label} error={errors[name]} className="sm:col-span-2" {...options}>
      {(control) => <Textarea {...control} name={name} defaultValue={value} />}
    </Field>
  );

  return (
    <form {...formProps} onChange={() => setSaved(false)} className="grid gap-6">
      <div className="grid items-start gap-5 sm:grid-cols-2">
        {text("title", "作品名称", { required: true })}
        {text("slug", "网址标识", {
          required: true,
          hint: "官网地址的最后一段，用小写字母、数字和连字符，例如 riverside-hotel。改了以后旧地址会自动跳转。",
        })}
        <Field
          label="作品类型"
          hint="真实项目要有展示授权才能发布。没有真实客户的一律选设计作品。"
          error={errors.type}
          required
        >
          {(control) => (
            <Select
              {...control}
              value={type}
              onValueChange={setType}
              options={optionsOf(workTypes)}
            />
          )}
        </Field>
        <Field label="建筑类型" error={errors.buildingType} required>
          {(control) => (
            <Select
              {...control}
              name="buildingType"
              defaultValue={values.buildingType ?? undefined}
              options={optionsOf(buildingTypes)}
            />
          )}
        </Field>
        {type === "real_project" ? (
          <>
            {text("location", "地点")}
            <Field label="年份" error={errors.year}>
              {(control) => (
                <Input
                  {...control}
                  name="year"
                  inputMode="numeric"
                  autoComplete="off"
                  defaultValue={values.year ?? ""}
                />
              )}
            </Field>
            {text("clientName", "客户名称", { hint: "授权范围包含公开名称时才填。" })}
          </>
        ) : null}
        {area("summary", "一句话设计要点", values.summary ?? "", {
          required: true,
          hint: "显示在首页和作品卡片上。",
        })}
        {area("body", "设计说明", values.body ?? "", {
          required: true,
          hint: "讲清业主关心什么、怎么解决，300 字以内。",
        })}
        {area("designPoints", "技术重点", (values.designPoints ?? []).join("\n"), {
          hint: "每行一条，最多 8 条。",
        })}
        {text("scale", "规模", { hint: "例如 高 98 米，26 层。" })}
        {text("facadeMaterials", "主要材质")}
        {text("designScope", "设计范围")}
        {text("colorTemperature", "色温", { hint: "例如 3000K 为主，入口 2700K。" })}
        {area("scenes", "场景模式", (values.scenes ?? []).join("\n"), {
          hint: "每行一种，例如：平日模式。",
        })}
        {area(
          "deliverables",
          "成果清单",
          (values.deliverableList ?? [])
            .map(({ name, count, unit }) => `${name} ${count} ${unit}`)
            .join("\n"),
          { hint: "每行写成“名称 数量 单位”，例如：立面灯位图 4 张。" },
        )}
        <Field
          label="排序"
          hint="数字小的排在前面。"
          error={errors.sortOrder}
          required
        >
          {(control) => (
            <Input
              {...control}
              name="sortOrder"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={values.sortOrder ?? 0}
            />
          )}
        </Field>
        <Checkbox
          label="精选，出现在首页"
          checked={featured}
          onCheckedChange={(checked) => {
            setFeatured(checked === true);
            setSaved(false);
          }}
          className="self-end"
        />
      </div>
      <FormFailure failure={failure} />
      {saved ? <Alert tone="success" title="作品资料已保存" /> : null}
      <Button {...submitProps} className="justify-self-start">
        {work ? "保存作品资料" : "保存，下一步上传图片"}
      </Button>
    </form>
  );
}
