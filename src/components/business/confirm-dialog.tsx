"use client";

import { AlertDialog as Primitive } from "radix-ui";
import { useState, type ReactNode } from "react";
import { messages } from "@/config/messages";
import { cn } from "../cn";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { dialogPanelStyles, overlayStyles } from "../ui/dialog";

/**
 * 不可恢复的操作的二次确认。consequence 写明后果，actionLabel 写动作本身（“删除文件”），不写“确定”。
 * 处理期间两个按钮都禁用且不能关闭；失败时留在弹窗内，可以重试。
 */
export function ConfirmDialog({
  trigger,
  title,
  consequence,
  actionLabel,
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  consequence: string;
  actionLabel: string;
  onConfirm: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function confirm() {
    setPending(true);
    setFailed(false);
    try {
      await onConfirm();
      setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <Primitive.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setFailed(false);
        setOpen(next);
      }}
    >
      <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Overlay className={overlayStyles} />
        <Primitive.Content className={cn(dialogPanelStyles, "max-w-md")}>
          <Primitive.Title className="text-h3">{title}</Primitive.Title>
          <Primitive.Description className="mt-2">{consequence}</Primitive.Description>
          {failed ? (
            <Alert tone="danger" title={messages.actionFailed} className="mt-4">
              {messages.unexpectedError}
            </Alert>
          ) : null}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Primitive.Cancel asChild>
              <Button variant="secondary" disabled={pending}>
                取消
              </Button>
            </Primitive.Cancel>
            <Button variant="danger" loading={pending} onClick={confirm}>
              {actionLabel}
            </Button>
          </div>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
