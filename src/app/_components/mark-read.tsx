"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { markReadAction } from "./mark-read-action";

/** 不传 id 时把全部通知标为已读。 */
export function MarkRead({ id, children }: { id?: string; children: ReactNode }) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState("");
  return (
    <span className="inline-flex items-center">
      <Button
        variant="ghost"
        className="px-3 text-sm"
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await markReadAction({ notificationId: id });
            setNotice(result.ok ? "" : result.message);
          })
        }
      >
        {children}
      </Button>
      <span role="status">{notice}</span>
    </span>
  );
}
