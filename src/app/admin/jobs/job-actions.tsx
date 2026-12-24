"use client";

import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { orThrow } from "@/components/form/action-result";
import { Button } from "@/components/ui/button";
import { resendDeliveryAction, retryJobAction } from "./actions";

export function RetryJob({ id, label }: { id: string; label: string }) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState("");
  return (
    <div className="flex items-center">
      <Button
        variant="ghost"
        className="-ml-3 px-3 text-sm"
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await retryJobAction({ jobId: id });
            if (!result.ok) setNotice(result.message);
          })
        }
      >
        重试<span className="sr-only">：{label}</span>
      </Button>
      <span role="status">{notice}</span>
    </div>
  );
}

/** 重发前要确认：对方可能已经收到过一次。 */
export function ResendDelivery({
  id,
  label,
  uncertain,
}: {
  id: string;
  label: string;
  uncertain: boolean;
}) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="-ml-3 px-3 text-sm">
          重发<span className="sr-only">：{label}</span>
        </Button>
      }
      title={`重发“${label}”？`}
      consequence={
        uncertain
          ? "上次发送途中程序中断，对方可能已经收到。请先核对，重发会让对方再收到一次。"
          : "会立即再发送一次。如果仍然失败，请改用电话联系对方。"
      }
      actionLabel="重新发送"
      onConfirm={() => orThrow(resendDeliveryAction({ deliveryId: id }))}
    />
  );
}
