import type { ReactNode } from "react";
import { DateTime } from "@/components/business/date-time";
import { DownloadLink } from "@/components/business/download-link";
import { StatusBadge } from "@/components/business/status-badge";
import { inquiryAttachmentTypes } from "@/config/business";
import { fileHref } from "@/config/routes";
import { formatBytes } from "@/modules/file";
import type { AttachmentItem } from "@/modules/inquiry";

/** 询单附件，客户门户和后台共用。 */
export function AttachmentList({
  items,
  actionFor,
}: {
  items: readonly AttachmentItem[];
  /** 每个文件后面的其他操作 */
  actionFor?: (item: AttachmentItem) => ReactNode;
}) {
  return (
    <ul aria-label="附件" className="divide-y divide-border">
      {items.map((item) => (
        <li key={item.fileId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
          <div className="min-w-0 grow basis-60">
            <p className="font-medium break-all text-heading">{item.name}</p>
            <p className="text-sm">
              {inquiryAttachmentTypes[item.category]} · {formatBytes(item.size)} ·{" "}
              <DateTime value={item.createdAt} />
            </p>
            {item.rejectReason ? <p className="text-sm text-danger">{item.rejectReason}</p> : null}
          </div>
          {item.status === "available" ? (
            <DownloadLink href={fileHref.download(item.fileId)} name={item.name} />
          ) : (
            <StatusBadge kind="file" state={item.status} />
          )}
          {actionFor?.(item)}
        </li>
      ))}
    </ul>
  );
}
