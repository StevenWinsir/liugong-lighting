import type { ReactNode } from "react";
import { DownloadLink } from "@/components/business/download-link";
import { StatusBadge } from "@/components/business/status-badge";
import { fileHref } from "@/config/routes";
import type { FileStatus } from "@/config/workflow";
import { formatBytes } from "@/modules/file";

/** 一组可以下载的文件。 */
export function FileLines({
  label,
  items,
  actionFor,
}: {
  label: string;
  items: ReadonlyArray<{
    fileId: string;
    name: string;
    size: number;
    status?: FileStatus;
    rejectReason?: string | null;
  }>;
  actionFor?: (fileId: string, name: string) => ReactNode;
}) {
  return (
    <ul aria-label={label} className="divide-y divide-border">
      {items.map(({ fileId, name, size, status = "available", rejectReason }) => (
        <li key={fileId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
          <div className="min-w-0 grow basis-52">
            <p className="break-all text-heading">{name}</p>
            <p className="text-sm">{formatBytes(size)}</p>
            {rejectReason ? <p className="text-sm text-danger">{rejectReason}</p> : null}
          </div>
          {status === "available" ? (
            <DownloadLink href={fileHref.download(fileId)} name={name} />
          ) : (
            <StatusBadge kind="file" state={status} />
          )}
          {actionFor?.(fileId, name)}
        </li>
      ))}
    </ul>
  );
}
