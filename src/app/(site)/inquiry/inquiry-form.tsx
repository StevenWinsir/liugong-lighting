"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Controller, useForm, useWatch, type Control, type FieldPath } from "react-hook-form";
import type { z } from "zod";
import type { ActionFailure } from "@/components/form/action-result";
import { CodeStep } from "@/components/form/code-step";
import { ConsentLabel } from "@/components/form/consent-label";
import { FormFailure } from "@/components/form/form-failure";
import { useReady } from "@/components/form/use-ready";
import { zodResolver } from "@/components/form/zod-resolver";
import { cn } from "@/components/cn";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { DateInput, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  budgetRanges,
  buildingHeights,
  buildingTypes,
  projectAreas,
  serviceTypes,
} from "@/config/business";
import { messages } from "@/config/messages";
import { routes } from "@/config/routes";
import { loginCodeSchema } from "@/modules/identity/client";
import { inquiryFormSchema, inquirySteps, type InquiryFormInput } from "@/modules/inquiry/client";
import { requestInquiryCodeAction, submitInquiryAction, verifyInquiryEmailAction } from "./actions";
import { blankValues, clearDraft, readDraft, saveDraft, type FormValues } from "./draft";

const steps = [
  { title: "项目情况", schema: inquirySteps.project },
  { title: "服务与要求", schema: inquirySteps.requirements },
  { title: "联系方式", schema: inquirySteps.contact },
] as const;
const LAST = steps.length - 1;

/** 表单里未选的下拉是空字符串，规则把它当作没填；输入类型以表单为准。 */
const formSchema = inquiryFormSchema as unknown as z.ZodType<FormValues, FormValues>;

const optionsOf = (labels: Readonly<Record<string, string>>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

type InquiryFormProps = {
  /** 从作品页带来的建筑类型 */
  building?: keyof typeof buildingTypes;
  /** 已登录客户的邮箱，先替客户填好，可以改 */
  email?: string;
};

/** 脚本就绪后换成带草稿的表单；在此之前显示同样的空表单，页面不会跳动。 */
export function InquiryForm({ building, email }: InquiryFormProps) {
  const ready = useReady();
  return (
    <Steps key={ready ? "ready" : "loading"} ready={ready} building={building} email={email} />
  );
}

type HistoryEntry = { index: number; url: string | null };
type NavigationHistory = {
  currentEntry: HistoryEntry | null;
  entries: () => HistoryEntry[];
};

/** 上一页的站内路径，只用来了解客户从哪里来。旧浏览器没有浏览记录接口时用来源地址。 */
function readSourcePage(): string | null {
  const { navigation } = window as Window & { navigation?: NavigationHistory };
  const index = navigation?.currentEntry?.index ?? 0;
  const previous = navigation?.entries()[index - 1]?.url ?? document.referrer;
  const { origin } = window.location;
  return previous.startsWith(`${origin}/`) ? new URL(previous).pathname : null;
}

function Steps({ ready, building, email = "" }: InquiryFormProps & { ready: boolean }) {
  const router = useRouter();
  const [draft] = useState(() => (ready ? readDraft() : null));
  const [openedAt] = useState(() => Date.now());
  const [submissionKey] = useState(
    () => draft?.submissionKey ?? (ready ? crypto.randomUUID() : ""),
  );
  const [step, setStep] = useState(draft?.step ?? 0);
  const [restored, setRestored] = useState(draft !== null);
  const [failure, setFailure] = useState<ActionFailure>();
  /** 开关“提交需求须先验证邮箱”打开时，验证码发到了哪里 */
  const [verifying, setVerifying] = useState<{
    email: string;
    sender: string;
  }>();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const honeypot = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const form = useForm<FormValues, unknown, FormValues>({
    defaultValues: {
      ...(draft?.values ?? { ...blankValues, email }),
      // 从另一个作品页进来时，以这次看的为准
      ...(building && { buildingType: building }),
    },
    resolver: zodResolver(formSchema),
    // 改正后立即去掉错误提示
    reValidateMode: "onChange",
  });
  const { control, register, trigger, getValues, setError, formState } = form;
  const { errors } = formState;
  const values = useWatch({ control });

  useEffect(() => {
    if (ready && !done && formState.isDirty) {
      saveDraft({ values: getValues(), step, submissionKey });
    }
  }, [values, step, ready, done, formState.isDirty, getValues, submissionKey]);

  function goTo(target: number) {
    setStep(target);
    setFailure(undefined);
    // 换步后从标题读起，手机上也回到表单开头
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "center" });
    });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending || done) return;
    const fields = Object.keys(steps[step]!.schema.shape) as FieldPath<FormValues>[];
    if (!(await trigger(fields, { shouldFocus: true }))) return;
    if (step < LAST) return goTo(step + 1);
    submit();
  }

  function submit() {
    setFailure(undefined);
    startTransition(async () => {
      try {
        const result = await submitInquiryAction({
          ...getValues(),
          submissionKey,
          sourcePage: readSourcePage(),
          website: honeypot.current?.value ?? "",
          elapsedMs: Date.now() - openedAt,
        });
        if (!result.ok) return showFailure(result);
        if (result.data === "verify_email") return await startVerification();
        setDone(true);
        clearDraft();
        router.push(routes.inquirySuccess);
      } catch {
        setFailure({ ok: false, message: messages.networkError });
      }
    });
  }

  async function startVerification() {
    const sent = await requestInquiryCodeAction({
      email: getValues("email"),
      consent: "on",
    });
    if (sent.ok) setVerifying(sent.data);
    else setFailure(sent);
  }

  /** 服务端指出某一项有问题时，回到那一步并标出来。 */
  function showFailure(result: ActionFailure) {
    const names = Object.keys(result.fieldErrors ?? {}) as (keyof InquiryFormInput)[];
    const target = steps.findIndex(({ schema }) => names.some((name) => name in schema.shape));
    for (const name of names) {
      if (name in blankValues) setError(name, { message: result.fieldErrors![name] });
    }
    if (target < 0)
      return setFailure({
        ok: false,
        message: result.message,
        trackingId: result.trackingId,
      });
    if (target !== step) goTo(target);
  }

  if (verifying) {
    return (
      <section aria-labelledby="verify-title">
        <h2 id="verify-title" className="text-h3">
          验证邮箱后提交
        </h2>
        <p className="mt-2 mb-5">
          最近垃圾提交较多，请用验证码确认邮箱是您本人的。填写的内容都还在。
        </p>
        <CodeStep
          {...verifying}
          schema={loginCodeSchema}
          submitLabel="验证并提交"
          verify={verifyInquiryEmailAction}
          resend={(input) => requestInquiryCodeAction({ ...input, consent: "on" })}
          onChangeEmail={() => {
            setVerifying(undefined);
            goTo(LAST);
          }}
          onSuccess={() => {
            setVerifying(undefined);
            submit();
          }}
        />
      </section>
    );
  }

  const messageOf = (name: keyof FormValues) => errors[name]?.message;
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="grid gap-6">
      <StepIndicator current={step} />
      {restored ? (
        <Alert
          title="已恢复您上次填写的内容"
          action={
            <Button
              variant="secondary"
              onClick={() => {
                clearDraft();
                form.reset({
                  ...blankValues,
                  email,
                  ...(building && { buildingType: building }),
                });
                setRestored(false);
                goTo(0);
              }}
            >
              清空重填
            </Button>
          }
        >
          内容只保存在这台设备的浏览器里，提交后自动清除。
        </Alert>
      ) : null}
      <h2 ref={heading} tabIndex={-1} className="scroll-mt-24 text-h3 outline-none">
        {steps[step]!.title}
      </h2>

      {step === 0 ? (
        <>
          <Field label="建筑类型" error={messageOf("buildingType")} required>
            {(props) => (
              <Controller
                control={control}
                name="buildingType"
                render={({ field }) => (
                  <Select
                    {...props}
                    value={field.value}
                    onValueChange={field.onChange}
                    options={optionsOf(buildingTypes)}
                  />
                )}
              />
            )}
          </Field>
          <Field label="所在城市" error={messageOf("city")} required>
            {(props) => (
              <Input
                {...props}
                {...register("city")}
                autoComplete="address-level2"
                placeholder="例如 杭州"
              />
            )}
          </Field>
          <Field label="项目名称" error={messageOf("projectName")}>
            {(props) => <Input {...props} {...register("projectName")} autoComplete="off" />}
          </Field>
          <div className="grid gap-6 sm:grid-cols-2">
            <OptionalSelect
              label="建筑高度"
              name="height"
              control={control}
              error={messageOf("height")}
              options={optionsOf(buildingHeights)}
            />
            <OptionalSelect
              label="建筑面积"
              name="area"
              control={control}
              error={messageOf("area")}
              options={optionsOf(projectAreas)}
            />
          </div>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Field
            label="需要哪些服务"
            hint="可以多选。"
            error={messageOf("services")}
            required
            group
          >
            {(props) => (
              <Controller
                control={control}
                name="services"
                render={({ field }) => (
                  <div
                    role="group"
                    aria-labelledby={props["aria-labelledby"]}
                    aria-describedby={props["aria-describedby"]}
                    className="grid sm:grid-cols-2 sm:gap-x-6"
                  >
                    {optionsOf(serviceTypes).map(({ value, label }, index) => (
                      <Checkbox
                        key={value}
                        ref={index === 0 ? field.ref : undefined}
                        label={label}
                        checked={field.value.includes(value as keyof typeof serviceTypes)}
                        aria-invalid={props["aria-invalid"]}
                        onCheckedChange={(checked) =>
                          field.onChange(
                            checked
                              ? [...field.value, value]
                              : field.value.filter((item) => item !== value),
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              />
            )}
          </Field>
          <div className="grid gap-6 sm:grid-cols-2">
            <OptionalSelect
              label="设计预算"
              name="budgetRange"
              control={control}
              error={messageOf("budgetRange")}
              options={optionsOf(budgetRanges)}
            />
            <Field label="希望完成的日期" error={messageOf("expectedDate")}>
              {(props) => <DateInput {...props} {...register("expectedDate")} />}
            </Field>
          </div>
          <Field
            label="其他要求"
            hint="例如希望亮灯的部位、喜欢或不喜欢的效果。图纸和照片在提交后上传。"
            error={messageOf("description")}
          >
            {(props) => <Textarea {...props} {...register("description")} maxLength={2000} />}
          </Field>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Field label="联系人" error={messageOf("contactName")} required>
            {(props) => <Input {...props} {...register("contactName")} autoComplete="name" />}
          </Field>
          <Field label="手机号" hint="我们用它联系您确认需求。" error={messageOf("phone")} required>
            {(props) => (
              <Input
                {...props}
                {...register("phone")}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
              />
            )}
          </Field>
          <Field
            label="邮箱"
            hint="用来接收回执，之后可以用它登录查看进度。"
            error={messageOf("email")}
            required
          >
            {(props) => (
              <Input
                {...props}
                {...register("email")}
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="name@example.com"
              />
            )}
          </Field>
          <div>
            <Controller
              control={control}
              name="consent"
              render={({ field }) => (
                <Checkbox
                  ref={field.ref}
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                  label={<ConsentLabel />}
                  aria-required
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? "consent-error" : undefined}
                />
              )}
            />
            {errors.consent ? (
              <p id="consent-error" className="text-sm text-danger">
                {errors.consent.message}
              </p>
            ) : null}
          </div>
        </>
      ) : null}

      {/* 真人看不到的字段，填了的就是程序（R6-04）。读屏和键盘都跳过 */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          网站
          <input ref={honeypot} type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <FormFailure failure={failure} />
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        {step > 0 ? (
          <Button variant="secondary" disabled={pending} onClick={() => goTo(step - 1)}>
            上一步
          </Button>
        ) : (
          <span className="hidden sm:block" />
        )}
        <Button type="submit" size="large" disabled={!ready} loading={pending || done}>
          {step < LAST ? "下一步" : "提交需求"}
        </Button>
      </div>
    </form>
  );
}

/** 选填的下拉项。 */
function OptionalSelect({
  control,
  name,
  label,
  options,
  error,
}: {
  control: Control<FormValues, unknown, FormValues>;
  name: "height" | "area" | "budgetRange";
  label: string;
  options: { value: string; label: string }[];
  error?: string;
}) {
  return (
    <Field label={label} error={error}>
      {(props) => (
        <Controller
          control={control}
          name={name}
          render={({ field }) => (
            <Select
              {...props}
              value={field.value ?? ""}
              onValueChange={field.onChange}
              options={options}
            />
          )}
        />
      )}
    </Field>
  );
}

function StepIndicator({ current }: { current: number }) {
  return (
    <ol aria-label="填写进度" className="grid grid-cols-3 gap-2">
      {steps.map(({ title }, index) => (
        <li
          key={title}
          aria-current={index === current ? "step" : undefined}
          className={cn(
            "border-t-2 pt-2 text-sm",
            index <= current
              ? "border-primary font-medium text-heading"
              : "border-border text-muted",
          )}
        >
          <span className="tabular-nums">{index + 1}</span> {title}
        </li>
      ))}
    </ol>
  );
}
