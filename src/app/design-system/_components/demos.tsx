"use client";

import { FolderOpen } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { EmptyState } from "@/components/business/empty-state";
import { Alert } from "@/components/ui/alert";
import { Tag } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, RadioGroup, Switch } from "@/components/ui/choice";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  DrawerContent,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { focusFirstError } from "@/components/ui/focus-first-error";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { LoadingArea, Skeleton } from "@/components/ui/skeleton";
import { buildingTypes } from "@/config/business";
import { messages } from "@/config/messages";

const buildingOptions = Object.entries(buildingTypes).map(([value, label]) => ({ value, label }));
const contactOptions = [
  { value: "phone", label: "电话" },
  { value: "wechat", label: "微信" },
  { value: "fax", label: "传真（禁用项）", disabled: true },
];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function ChoiceDemos() {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      <div>
        <Checkbox label="多选，默认" />
        <Checkbox label="多选，已选" defaultChecked />
        <Checkbox label="多选，禁用" disabled />
        <Checkbox label="多选，错误" aria-invalid />
      </div>
      <Field label="单选" required group>
        {(control) => <RadioGroup {...control} options={contactOptions} defaultValue="phone" />}
      </Field>
      <Field label="单选，错误" required group error="请选择一种联系方式">
        {(control) => <RadioGroup {...control} options={contactOptions.slice(0, 2)} />}
      </Field>
      <div>
        <Switch label="开关，关闭" />
        <Switch label="开关，打开" defaultChecked />
        <Switch label="开关，禁用" disabled />
      </div>
    </div>
  );
}

export function TagDemos() {
  const [tags, setTags] = useState(["酒店", "办公楼", "桥梁"]);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Tag>只读标签</Tag>
      {tags.map((tag) => (
        <Tag key={tag} onRemove={() => setTags((all) => all.filter((item) => item !== tag))}>
          {tag}
        </Tag>
      ))}
      <Tag disabled onRemove={() => {}}>
        禁用
      </Tag>
    </div>
  );
}

export function OverlayDemos() {
  return (
    <div className="flex flex-wrap gap-3">
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="secondary">打开对话框</Button>
        </DialogTrigger>
        <DialogContent title="补充说明" description="按 Esc、点击遮罩或关闭按钮都可以退出。">
          <Field label="说明">{(control) => <Textarea {...control} />}</Field>
          <div className="mt-6 flex justify-end">
            <DialogClose asChild>
              <Button>保存说明</Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="secondary">打开抽屉</Button>
        </DialogTrigger>
        <DrawerContent title="筛选">
          <Field label="建筑类型">
            {(control) => <Select {...control} options={buildingOptions} />}
          </Field>
        </DrawerContent>
      </Dialog>
      <ConfirmDialog
        trigger={<Button variant="secondary">确认弹窗，成功</Button>}
        title="删除这个文件？"
        consequence="删除后客户将无法下载，且不能恢复。"
        actionLabel="删除文件"
        onConfirm={async () => {
          await wait(800);
        }}
      />
      <ConfirmDialog
        trigger={<Button variant="secondary">确认弹窗，失败</Button>}
        title="作废这份报价？"
        consequence="作废后客户不能再接受它，需要重新发送新版本。"
        actionLabel="作废报价"
        onConfirm={async () => {
          await wait(800);
          throw new Error("演示失败");
        }}
      />
    </div>
  );
}

const required = {
  name: "请填写联系人",
  email: "请输入正确的邮箱，例如 name@example.com",
  building: "请选择建筑类型",
  agree: "请先阅读并勾选同意",
};
type Errors = Partial<typeof required>;

/** 提交后的加载、成功、失败，以及出错时保留内容并定位到第一个错误。 */
export function FormDemo() {
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<"idle" | "pending" | "success" | "failed">("idle");
  const [building, setBuilding] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [shouldFail, setShouldFail] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const invalid = {
      name: !String(data.get("name")).trim(),
      email: !/^\S+@\S+\.\S+$/.test(String(data.get("email"))),
      building: !building,
      agree: !agreed,
    };
    const found = Object.fromEntries(
      Object.entries(required).filter(([key]) => invalid[key as keyof typeof invalid]),
    );
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setStatus("idle");
      // 等错误状态渲染完再定位
      requestAnimationFrame(() => focusFirstError(form));
      return;
    }
    setStatus("pending");
    await wait(1000);
    setStatus(shouldFail ? "failed" : "success");
  }

  return (
    <form noValidate onSubmit={submit} aria-label="表单示范" className="grid max-w-prose gap-6">
      <Field label="联系人" required error={errors.name}>
        {(control) => <Input {...control} name="name" autoComplete="off" />}
      </Field>
      <Field label="邮箱" hint="用来接收报价和进度" required error={errors.email}>
        {(control) => <Input {...control} name="email" type="email" autoComplete="off" />}
      </Field>
      <Field label="建筑类型" required error={errors.building}>
        {(control) => (
          <Select
            {...control}
            options={buildingOptions}
            value={building}
            onValueChange={setBuilding}
          />
        )}
      </Field>
      <Field label="希望完成的日期">{(control) => <DateInput {...control} name="date" />}</Field>
      <div>
        <Checkbox
          label="我已阅读并同意隐私政策"
          checked={agreed}
          onCheckedChange={(value) => setAgreed(value === true)}
          aria-invalid={errors.agree ? true : undefined}
          aria-describedby={errors.agree ? "agree-error" : undefined}
        />
        {errors.agree ? (
          <p id="agree-error" className="text-sm text-danger">
            {errors.agree}
          </p>
        ) : null}
        <Switch label="演示提交失败" checked={shouldFail} onCheckedChange={setShouldFail} />
      </div>
      {status === "success" ? (
        <Alert tone="success" title="提交成功">
          这是演示，没有发送任何内容。
        </Alert>
      ) : null}
      {status === "failed" ? (
        <Alert tone="danger" title={messages.actionFailed}>
          内容已保留，请稍后再提交一次。
        </Alert>
      ) : null}
      <Button type="submit" variant="secondary" loading={status === "pending"} className="w-fit">
        {status === "pending" ? "正在提交" : "提交演示表单"}
      </Button>
    </form>
  );
}

const phases = { loading: "加载中", ready: "成功", failed: "失败", empty: "空数据" } as const;

/** 列表类内容的四种表现。 */
export function AsyncStates() {
  const [phase, setPhase] = useState<keyof typeof phases>("loading");
  return (
    <div>
      <div role="group" aria-label="切换状态" className="flex flex-wrap gap-2">
        {Object.entries(phases).map(([key, label]) => (
          <Button
            key={key}
            variant={key === phase ? "secondary" : "ghost"}
            aria-pressed={key === phase}
            onClick={() => setPhase(key as keyof typeof phases)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="mt-4 min-h-64 rounded-card border border-border p-6">
        {phase === "loading" ? (
          <LoadingArea className="grid gap-4">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-6" />
            <Skeleton className="h-6 w-4/5" />
          </LoadingArea>
        ) : null}
        {phase === "ready" ? <p>内容加载完成，正常显示。</p> : null}
        {phase === "failed" ? (
          <Alert
            tone="danger"
            title="列表没有加载出来"
            action={
              <Button variant="secondary" onClick={() => setPhase("loading")}>
                {messages.retry}
              </Button>
            }
          >
            请检查网络后重试。
          </Alert>
        ) : null}
        {phase === "empty" ? (
          <EmptyState
            icon={FolderOpen}
            title="还没有文件"
            description="上传后的图纸会显示在这里。"
            action={<Button variant="secondary">上传文件</Button>}
          />
        ) : null}
      </div>
    </div>
  );
}

export function SelectDemos() {
  return (
    <>
      <Field label="下拉，默认">
        {(control) => <Select {...control} options={buildingOptions} />}
      </Field>
      <Field label="下拉，禁用">
        {(control) => (
          <Select {...control} disabled options={buildingOptions} defaultValue="hotel" />
        )}
      </Field>
      <Field label="下拉，错误" error="请选择建筑类型">
        {(control) => <Select {...control} options={buildingOptions} />}
      </Field>
    </>
  );
}
