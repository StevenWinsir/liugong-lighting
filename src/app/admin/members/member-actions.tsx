"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "@/components/form/action-result";
import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  disableMemberAction,
  resendPasswordLinkAction,
  resetTwoFactorAction,
  restoreMemberAction,
} from "./actions";

type Props = { id: string; name: string; disabled: boolean; twoFactorEnabled: boolean };

/** 弹窗靠抛错得知失败，把返回的失败结果转成错误。 */
async function orThrow(result: Promise<ActionResult<unknown>>): Promise<void> {
  const settled = await result;
  if (!settled.ok) throw new Error(settled.message);
}

export function MemberActions({ id, name, disabled, twoFactorEnabled }: Props) {
  const input = { memberId: id };
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState("");

  if (disabled) {
    return (
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          className="-ml-3 px-3 text-sm"
          loading={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await restoreMemberAction(input);
              if (!result.ok) setNotice(result.message);
            })
          }
        >
          恢复<span className="sr-only">{name}</span>
        </Button>
        <span role="status">{notice}</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        className="-ml-3 px-3 text-sm"
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await resendPasswordLinkAction(input);
            if (!result.ok) setNotice(result.message);
            else setNotice(result.data.mailSent ? "已发送" : "邮件没有发出去，请稍后重试");
          })
        }
      >
        发送设置密码链接<span className="sr-only">给{name}</span>
      </Button>
      {twoFactorEnabled ? (
        <ConfirmDialog
          trigger={
            <Button variant="ghost" className="px-3 text-sm">
              重置两步验证<span className="sr-only">：{name}</span>
            </Button>
          }
          title={`重置${name}的两步验证？`}
          consequence="对方会退出所有设备，之后只用密码就能登录，直到重新开启。请先确认是本人提出的。"
          actionLabel="重置两步验证"
          onConfirm={() => orThrow(resetTwoFactorAction(input))}
        />
      ) : null}
      <ConfirmDialog
        trigger={
          <Button variant="ghost" className="px-3 text-sm text-danger">
            停用<span className="sr-only">{name}</span>
          </Button>
        }
        title={`停用${name}？`}
        consequence="对方会立即退出所有设备，不能再登录。历史记录保留，之后可以恢复。"
        actionLabel="停用成员"
        onConfirm={() => orThrow(disableMemberAction(input))}
      />
      <span role="status" className="px-2">
        {notice}
      </span>
    </div>
  );
}
