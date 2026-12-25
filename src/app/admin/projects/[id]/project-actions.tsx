"use client";

import { useRef, useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { optionsOf, type Option } from "@/components/form/options";
import { useActionForm } from "@/components/form/use-action-form";
import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { orThrow } from "@/components/form/action-result";
import { Button } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { projectRoles } from "@/config/business";
import { projectWorkflow } from "@/config/workflow";
import {
  milestoneSchema,
  paidTransitions,
  projectMemberSchema,
  projectPlanSchema,
  projectTransitionSchema,
  staffMessageSchema,
  transitionNeeds,
  type ProjectStatus,
} from "@/modules/project/client";
import { FormDialog } from "../../../_components/form-dialog";
import {
  postStaffMessageAction,
  removeMemberAction,
  removeMilestoneAction,
  saveMilestoneAction,
  saveProjectPlanAction,
  setMemberAction,
  transitionProjectAction,
} from "../actions";

/** 按钮写要做的事，不写状态名 */
const transitionLabels: Readonly<Record<string, string>> = {
  "pending:in_progress": "启动项目",
  "in_progress:delivered": "转为已交付",
  "in_progress:paused": "暂停项目",
  "paused:in_progress": "恢复项目",
  "delivered:completed": "完结项目",
  "delivered:in_progress": "退回进行中",
};
const transitionHints: Readonly<Record<string, string>> = {
  "pending:in_progress": "首笔款还没有登记收齐。请先到“合同与收款”登记；需要先开工的，写明理由。",
  "in_progress:delivered": "必交成果要全部由客户确认。",
  "in_progress:paused": "暂停期间不能上传成果。恢复后，计划日期按暂停的天数顺延。",
  "paused:in_progress": "计划交付日和没完成的里程碑，会按暂停的天数顺延。",
  "delivered:completed": "款项还没有结清，请写明怎么处理。完结后项目不能再修改。",
};
/** 收款登记已经满足条件时，不用写理由 */
const paidHints: Readonly<Record<string, string>> = {
  "pending:in_progress": "首笔款已经登记，可以开工。",
  "delivered:completed": "款项已经结清。完结后项目不能再修改，客户在保留期内仍可下载成果。",
};

/** 变更项目状态（handoff 10.4）。 */
export function ProjectTransitions({
  projectId,
  version,
  status,
  isPaid = false,
}: {
  projectId: string;
  version: number;
  status: ProjectStatus;
  /** 开工前看首笔款，完结前看有没有结清 */
  isPaid?: boolean;
}) {
  return projectWorkflow[status].next.map((to) => {
    const key = `${status}:${to}`;
    const isEnding = to === "terminated";
    const label = isEnding ? "终止项目" : transitionLabels[key]!;
    const isReady = isPaid && paidTransitions.includes(key);
    const needs = isReady ? undefined : transitionNeeds[key];
    const isMain = to === "delivered" || to === "completed" || (to === "in_progress" && status !== "delivered");
    return (
      <FormDialog
        key={to}
        trigger={
          <Button
            variant={isMain ? "primary" : isEnding ? "ghost" : "secondary"}
            className={isEnding ? "text-danger" : undefined}
          >
            {label}
          </Button>
        }
        title={label}
        description={isEnding ? "终止后不能恢复，项目不能再修改。" : isReady ? paidHints[key] : transitionHints[key]}
        schema={projectTransitionSchema}
        action={transitionProjectAction}
        extra={{ projectId, version, from: status, to, isPaid: isReady }}
        submitLabel={label}
      >
        {(errors) => (
          <>
            {needs?.reason ? (
              <Field label="原因" hint="只有工作室能看到。" error={errors.reason} required>
                {(control) => <Textarea {...control} name="reason" maxLength={500} />}
              </Field>
            ) : null}
            {needs?.settlement ? (
              <Field
                label="款项处理"
                hint="例如“尾款已收齐”，或怎么退补。只有工作室能看到。"
                error={errors.settlementNote}
                required
              >
                {(control) => <Textarea {...control} name="settlementNote" maxLength={500} />}
              </Field>
            ) : null}
          </>
        )}
      </FormDialog>
    );
  });
}

export function EditPlan({
  projectId,
  version,
  plan,
  staff,
}: {
  projectId: string;
  version: number;
  plan: {
    name: string;
    managerId: string | null;
    plannedStartOn: string | null;
    plannedDeliveryOn: string | null;
  };
  staff: readonly Option[];
}) {
  const manager = staff.some(({ value }) => value === plan.managerId) ? plan.managerId! : undefined;
  return (
    <FormDialog
      trigger={<Button variant="secondary">修改计划</Button>}
      title="修改计划"
      schema={projectPlanSchema}
      action={saveProjectPlanAction}
      extra={{ projectId, version }}
      submitLabel="保存计划"
    >
      {(errors) => (
        <>
          <Field label="项目名称" hint="客户会看到。" error={errors.name} required>
            {(control) => (
              <Input {...control} name="name" defaultValue={plan.name} maxLength={100} />
            )}
          </Field>
          <Field label="负责人" hint="收到客户的答复、留言和各类提醒。" error={errors.managerId}>
            {(control) => (
              <Select {...control} name="managerId" defaultValue={manager} options={staff} />
            )}
          </Field>
          <Field label="计划开始" error={errors.plannedStartOn}>
            {(control) => (
              <DateInput
                {...control}
                name="plannedStartOn"
                defaultValue={plan.plannedStartOn ?? ""}
              />
            )}
          </Field>
          <Field label="计划交付" hint="客户会看到。" error={errors.plannedDeliveryOn}>
            {(control) => (
              <DateInput
                {...control}
                name="plannedDeliveryOn"
                defaultValue={plan.plannedDeliveryOn ?? ""}
              />
            )}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function AddMember({ projectId, staff }: { projectId: string; staff: readonly Option[] }) {
  return (
    <FormDialog
      trigger={<Button variant="secondary">添加成员</Button>}
      title="添加成员"
      description="成员能看到这个项目，并上传成果。再次添加同一个人可以改分工。"
      schema={projectMemberSchema}
      action={setMemberAction}
      extra={{ projectId }}
      submitLabel="添加"
    >
      {(errors) => (
        <>
          <Field label="成员" error={errors.userId} required>
            {(control) => <Select {...control} name="userId" options={staff} />}
          </Field>
          <Field label="分工" error={errors.role} required>
            {(control) => <Select {...control} name="role" options={optionsOf(projectRoles)} />}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function RemoveMember({
  projectId,
  userId,
  name,
}: {
  projectId: string;
  userId: string;
  name: string;
}) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          移除<span className="sr-only">{name}</span>
        </Button>
      }
      title={`移除成员“${name}”？`}
      consequence="移除后对方不能再打开这个项目。已经上传的成果和记录保留。"
      actionLabel="移除成员"
      onConfirm={() => orThrow(removeMemberAction({ projectId, userId }))}
    />
  );
}

type Milestone = { id: string; name: string; plannedOn: string | null; completedOn: string | null };

/** 新增或修改里程碑。填了完成日期就算完成。 */
export function MilestoneDialog({
  projectId,
  milestone,
}: {
  projectId: string;
  milestone?: Milestone;
}) {
  return (
    <FormDialog
      trigger={
        milestone ? (
          <Button variant="ghost" className="-ml-3 px-3 text-sm">
            修改<span className="sr-only">里程碑：{milestone.name}</span>
          </Button>
        ) : (
          <Button variant="secondary">添加里程碑</Button>
        )
      }
      title={milestone ? "修改里程碑" : "添加里程碑"}
      description="客户会看到名称和日期。"
      schema={milestoneSchema}
      action={saveMilestoneAction}
      extra={{ projectId, milestoneId: milestone?.id ?? "" }}
      submitLabel="保存"
    >
      {(errors) => (
        <>
          <Field label="名称" error={errors.name} required>
            {(control) => (
              <Input
                {...control}
                name="name"
                defaultValue={milestone?.name}
                placeholder="例如 方案设计"
                maxLength={60}
              />
            )}
          </Field>
          <Field label="计划日期" error={errors.plannedOn}>
            {(control) => (
              <DateInput {...control} name="plannedOn" defaultValue={milestone?.plannedOn ?? ""} />
            )}
          </Field>
          <Field label="完成日期" hint="完成后再填。" error={errors.completedOn}>
            {(control) => (
              <DateInput
                {...control}
                name="completedOn"
                defaultValue={milestone?.completedOn ?? ""}
              />
            )}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

export function RemoveMilestone({ projectId, milestone }: { projectId: string; milestone: Milestone }) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          删除<span className="sr-only">里程碑：{milestone.name}</span>
        </Button>
      }
      title={`删除里程碑“${milestone.name}”？`}
      consequence="归在它下面的成果会保留，只是不再属于任何里程碑。"
      actionLabel="删除里程碑"
      onConfirm={() => orThrow(removeMilestoneAction({ projectId, milestoneId: milestone.id }))}
    />
  );
}

/** 员工写留言。必须先选谁能看到，没有默认值（R7-10）。 */
export function StaffMessageForm({ projectId }: { projectId: string }) {
  const content = useRef<HTMLTextAreaElement>(null);
  const [visibility, setVisibility] = useState("");
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: staffMessageSchema,
    action: postStaffMessageAction,
    extra: () => ({ projectId }),
    onSuccess: () => {
      if (content.current) content.current.value = "";
      // 每条都重新选，免得下一条内部的话沿用“客户可见”
      setVisibility("");
    },
  });
  return (
    <form {...formProps} className="grid gap-4">
      <Field label="写留言" error={errors.content} required>
        {(control) => <Textarea {...control} ref={content} name="content" maxLength={2000} />}
      </Field>
      <Field label="谁能看到" error={errors.visibility} group required>
        {(control) => (
          <RadioGroup
            {...control}
            name="visibility"
            value={visibility}
            onValueChange={setVisibility}
            options={[
              { value: "customer", label: "客户可见，会发邮件通知客户" },
              { value: "internal", label: "仅内部可见，只有工作室成员能看到" },
            ]}
          />
        )}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps} variant="secondary" className="justify-self-start">
        发布留言
      </Button>
    </form>
  );
}
