"use client";

import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { useActionForm } from "@/components/form/use-action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/choice";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { loginLimits } from "@/config/limits";
import { memberSchema } from "@/modules/identity/client";
import { createMemberAction } from "./actions";

type Created = { email: string; mailSent: boolean };

export function AddMember() {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<Created>();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setCreated(undefined);
      }}
    >
      <DialogTrigger asChild>
        <Button>新增成员</Button>
      </DialogTrigger>
      <DialogContent title="新增成员">
        {created ? <Result {...created} /> : <MemberForm onCreated={setCreated} />}
      </DialogContent>
    </Dialog>
  );
}

function Result({ email, mailSent }: Created) {
  return mailSent ? (
    <Alert tone="success" title="成员已添加">
      设置密码的链接已发送到 {email}，{loginLimits.staffInviteHours} 小时内有效。
    </Alert>
  ) : (
    <Alert tone="warning" title="成员已添加，但邮件没有发出去">
      请过几分钟，在列表中点“发送设置密码链接”重试。
    </Alert>
  );
}

function MemberForm({ onCreated }: { onCreated: (created: Created) => void }) {
  const { failure, errors, formProps, submitProps } = useActionForm({
    schema: memberSchema,
    action: createMemberAction,
    onSuccess: ({ mailSent }, input) => onCreated({ email: String(input.email).trim(), mailSent }),
  });
  return (
    <form {...formProps} className="grid gap-5">
      <Field label="姓名" error={errors.name} required>
        {(control) => <Input name="name" autoComplete="off" {...control} />}
      </Field>
      <Field label="邮箱" hint="用于登录和接收设置密码的链接。" error={errors.email} required>
        {(control) => <Input type="email" name="email" autoComplete="off" {...control} />}
      </Field>
      <Field label="角色" error={errors.role} required group>
        {(control) => (
          <RadioGroup
            name="role"
            defaultValue="designer"
            options={[
              { value: "designer", label: "设计师：处理询单和自己参与的项目" },
              { value: "admin", label: "管理员：全部权限，须开启两步验证" },
            ]}
            {...control}
          />
        )}
      </Field>
      <FormFailure failure={failure} />
      <Button {...submitProps}>添加并发送链接</Button>
    </form>
  );
}
