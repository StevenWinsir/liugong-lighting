"use client";

import { useState } from "react";
import { optionsOf } from "@/components/form/options";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { deliverableTypes } from "@/config/business";
import { deliverableCreationSchema, deliverableUpdateSchema } from "@/modules/project/client";
import { FormDialog } from "../../../_components/form-dialog";
import { createDeliverableAction, updateDeliverableAction } from "../actions";

/** 下拉不能有空值，用它表示不归入里程碑 */
const NONE = "none";

/** 新增或修改一项成果。 */
export function DeliverableDialog({
  projectId,
  includedRevisions,
  milestones,
  deliverable,
  canSetRevisions,
}: {
  projectId: string;
  /** 报价约定的修改次数 */
  includedRevisions: number;
  milestones: ReadonlyArray<{ id: string; name: string }>;
  deliverable?: {
    id: string;
    name: string;
    type: keyof typeof deliverableTypes;
    milestoneId: string | null;
    isRequired: boolean;
  };
  canSetRevisions: boolean;
}) {
  const [milestoneId, setMilestoneId] = useState(deliverable?.milestoneId ?? NONE);
  const [isRequired, setRequired] = useState(deliverable?.isRequired ?? true);
  return (
    <FormDialog
      trigger={
        <Button variant="secondary">{deliverable ? "修改信息" : "添加成果"}</Button>
      }
      title={deliverable ? "修改成果信息" : "添加成果"}
      description={deliverable ? undefined : "先建好要交付的每一项，做好后再上传文件、提交给客户审核。"}
      schema={deliverable ? deliverableUpdateSchema : deliverableCreationSchema}
      action={deliverable ? updateDeliverableAction : createDeliverableAction}
      extra={{
        ...(deliverable ? { deliverableId: deliverable.id } : { projectId }),
        milestoneId: milestoneId === NONE ? "" : milestoneId,
        isRequired,
      }}
      submitLabel={deliverable ? "保存" : "添加"}
    >
      {(errors) => (
        <>
          <Field label="名称" hint="客户会看到。" error={errors.name} required>
            {(control) => (
              <Input
                {...control}
                name="name"
                defaultValue={deliverable?.name}
                placeholder="例如 沿江立面夜景效果图"
                maxLength={100}
              />
            )}
          </Field>
          <Field label="成果类型" error={errors.type} required>
            {(control) => (
              <Select
                {...control}
                name="type"
                defaultValue={deliverable?.type}
                options={optionsOf(deliverableTypes)}
              />
            )}
          </Field>
          {milestones.length > 0 ? (
            <Field label="所属里程碑" error={errors.milestoneId}>
              {(control) => (
                <Select
                  {...control}
                  value={milestoneId}
                  onValueChange={setMilestoneId}
                  options={[
                    { value: NONE, label: "不归入" },
                    ...milestones.map(({ id, name }) => ({ value: id, label: name })),
                  ]}
                />
              )}
            </Field>
          ) : null}
          {canSetRevisions ? (
            <Field
              label="包含的修改次数"
              hint="默认按报价约定。"
              error={errors.includedRevisions}
              required
            >
              {(control) => (
                <Input
                  {...control}
                  name="includedRevisions"
                  defaultValue={includedRevisions}
                  inputMode="numeric"
                />
              )}
            </Field>
          ) : null}
          <Checkbox
            label="必交成果：没有确认时，项目不能转为已交付"
            checked={isRequired}
            onCheckedChange={(checked) => setRequired(checked === true)}
          />
        </>
      )}
    </FormDialog>
  );
}
