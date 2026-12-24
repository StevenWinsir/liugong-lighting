"use client";

import { useState, useTransition } from "react";
import { messages } from "@/config/messages";
import type { ActionFailure, ActionResult } from "./action-result";
import { useReady } from "./use-ready";

/** 内容不在普通表单控件里（例如可以增减、排序的列表）时的保存。普通表单用 useActionForm。 */
export function useSave<Input, T>(
  action: (input: Input) => Promise<ActionResult<T>>,
  onSaved?: (data: T) => void,
) {
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<ActionFailure>();
  const ready = useReady();
  return {
    failure,
    setFailure,
    save(input: Input) {
      if (pending) return;
      setFailure(undefined);
      startTransition(async () => {
        try {
          const result = await action(input);
          if (result.ok) onSaved?.(result.data);
          else setFailure(result);
        } catch {
          setFailure({ ok: false, message: messages.networkError });
        }
      });
    },
    /** 传给保存按钮 */
    buttonProps: { loading: pending, disabled: !ready } as const,
  };
}
