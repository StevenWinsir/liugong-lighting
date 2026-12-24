import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Inbox } from "@/modules/notification";
import { MarkRead } from "./mark-read";

/** 站内通知列表，客户的“消息”页和员工的工作台共用。 */
export function InboxList({ inbox }: { inbox: Inbox }) {
  return (
    <>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
        <p>{inbox.unread > 0 ? `${inbox.unread} 条未读` : "没有未读消息"}</p>
        {inbox.unread > 0 ? <MarkRead>全部标为已读</MarkRead> : null}
      </div>
      <ul aria-label="通知" className="mt-2 grid gap-3">
        {inbox.items.map((item) => (
          <li key={item.id} className="rounded-card border border-border bg-background p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {item.read ? null : <Badge tone="info">未读</Badge>}
              <p className="font-medium text-heading">{item.title}</p>
              <p className="text-sm text-muted sm:ml-auto">
                <DateTime value={item.createdAt} />
              </p>
            </div>
            {item.body ? <p className="mt-1 break-words">{item.body}</p> : null}
            <div className="mt-1 -ml-3 flex flex-wrap">
              {item.href ? (
                <Button asChild variant="ghost" className="px-3 text-sm">
                  <Link href={item.href}>
                    查看<span className="sr-only">：{item.title}</span>
                  </Link>
                </Button>
              ) : null}
              {item.read ? null : (
                <MarkRead id={item.id}>
                  标为已读<span className="sr-only">：{item.title}</span>
                </MarkRead>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
