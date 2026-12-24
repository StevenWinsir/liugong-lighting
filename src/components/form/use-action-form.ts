"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
} from "react";
import type { z } from "zod";
import { messages } from "@/config/messages";
import { focusFirstError } from "../ui/focus-first-error";
import { toFieldErrors, type ActionFailure, type ActionResult } from "./action-result";

const never = () => () => {};

/** 页面脚本是否就绪。就绪前禁用提交按钮，避免浏览器用默认方式提交表单。 */
const useReady = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

type Options<T> = {
  /** 与服务端共用的输入规则 */
  schema: z.ZodType;
  action: (input: Record<string, unknown>) => Promise<ActionResult<T>>;
  onSuccess?: (data: T, input: Record<string, unknown>) => void;
  /** 不在表单控件里的内容 */
  extra?: () => Record<string, unknown>;
};

/** 表单提交：先在浏览器校验，再调用服务端操作；失败时显示原因并把焦点移到第一个出错项。 */
export function useActionForm<T>({ schema, action, onSuccess, extra }: Options<T>) {
  const [failure, setFailure] = useState<ActionFailure>();
  const [pending, startTransition] = useTransition();
  const ready = useReady();
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (failure?.fieldErrors && form.current) focusFirstError(form.current);
  }, [failure]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const input = { ...Object.fromEntries(new FormData(event.currentTarget)), ...extra?.() };
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors = toFieldErrors(parsed.error.issues);
      setFailure({ ok: false, message: messages.checkForm, fieldErrors });
      return;
    }
    setFailure(undefined);
    startTransition(async () => {
      try {
        const result = await action(input);
        if (result.ok) onSuccess?.(result.data, input);
        else setFailure(result);
      } catch (error) {
        // 跳转由框架处理；网络中断时给出可以重试的提示，已填内容保留
        if (isFrameworkError(error)) throw error;
        setFailure({ ok: false, message: messages.networkError });
      }
    });
  }

  return {
    pending,
    failure,
    errors: failure?.fieldErrors ?? {},
    /** 传给 form。method 是保险：即使脚本没有执行，密码也不会出现在网址里 */
    formProps: { ref: form, onSubmit, method: "post", noValidate: true } as const,
    /** 传给提交按钮 */
    submitProps: { type: "submit", loading: pending, disabled: !ready } as const,
  };
}

const isFrameworkError = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "digest" in error &&
  String(error.digest).startsWith("NEXT_");
