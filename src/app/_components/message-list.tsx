import { Eye, Lock } from "lucide-react";
import Link from "next/link";
import { cn } from "@/components/cn";
import { DateTime } from "@/components/business/date-time";
import { Badge } from "@/components/ui/badge";
import type { MessageItem } from "@/modules/project";

/**
 * 项目留言，旧的在上。员工那边每条都标明谁能看到：内部留言用醒目的底色和锁形图标，
 * 不会和给客户看的混淆（R7-10）。客户那边只取得到给他看的，不需要标。
 */
export function MessageList({
  items,
  showVisibility,
  olderHref,
}: {
  items: readonly MessageItem[];
  showVisibility: boolean;
  /** 还有更早的留言时，查看它们的地址 */
  olderHref: string | null;
}) {
  if (items.length === 0) return <p>还没有留言。</p>;
  return (
    <>
      {olderHref ? (
        <p className="mb-3">
          <Link
            href={olderHref}
            className="inline-flex min-h-11 items-center text-link underline underline-offset-4"
          >
            查看更早的留言
          </Link>
        </p>
      ) : null}
      <ul aria-label="留言" className="grid gap-3">
        {items.map((item) => (
          <li
            key={item.id}
            className={cn(
              "rounded-card border p-4",
              item.isInternal ? "border-warning bg-warning-soft" : "border-border bg-background",
            )}
          >
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              {showVisibility ? (
                item.isInternal ? (
                  <Badge tone="warning" className="border border-warning">
                    <Lock aria-hidden className="size-4" />
                    仅内部可见
                  </Badge>
                ) : (
                  <Badge tone="info">
                    <Eye aria-hidden className="size-4" />
                    客户可见
                  </Badge>
                )
              ) : null}
              <span className="font-medium text-heading">{nameOf(item)}</span>
              <DateTime value={item.createdAt} />
            </p>
            <p className="mt-2 break-words whitespace-pre-line text-heading">{item.content}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

function nameOf({ author, fromCustomer, isMine }: MessageItem): string {
  if (isMine) return "我";
  return author ?? (fromCustomer ? "客户" : "工作室");
}
