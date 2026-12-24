import type { Metadata } from "next";
import { Files, FileText } from "lucide-react";
import Image from "next/image";
import { DateTime } from "@/components/business/date-time";
import { DownloadLink } from "@/components/business/download-link";
import { EmptyState } from "@/components/business/empty-state";
import { StatusBadge } from "@/components/business/status-badge";
import { Button } from "@/components/ui/button";
import { FilterLinks } from "@/components/ui/filter-links";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { fileHref, routes } from "@/config/routes";
import { uploadPolicy, uploadScenes } from "@/config/upload";
import { fileWorkflow, type FileStatus } from "@/config/workflow";
import { fileListSchema, formatBytes, listFiles, type FileListItem } from "@/modules/file";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";
import { DeleteFile } from "./delete-file";
import { AssetUploader } from "./asset-uploader";

export const metadata: Metadata = { title: "文件" };

export default async function FilesPage({ searchParams }: PageProps<"/admin/files">) {
  const actor = await requireStaff("content.manage");
  const query = fileListSchema.parse(await readSearchParams(searchParams));
  const { items, pageCount } = await listFiles(actor, query);
  const hrefFor = (status?: FileStatus, page?: number) =>
    listHref(routes.adminFiles, { status, page });
  const filters = Object.entries(fileWorkflow) as [FileStatus, { label: string }][];
  return (
    <>
      <h1 className="text-h1">文件</h1>
      <section aria-labelledby="upload-title" className="mt-6">
        <h2 id="upload-title" className="text-h3">
          上传作品素材
        </h2>
        <p className="mt-1 mb-4">
          图片会自动生成官网用的多种尺寸并去掉拍摄信息，可公开访问；原文件只有管理员能下载。
        </p>
        <AssetUploader />
      </section>
      <section aria-labelledby="list-title" className="mt-10">
        <h2 id="list-title" className="text-h3">
          全部文件
        </h2>
        <p className="mt-1 mb-4">
          下载链接仅供本次使用，{uploadPolicy.downloadLinkTtlMinutes} 分钟后失效，请不要转发。
        </p>
        <FilterLinks
          label="按状态筛选"
          items={[
            { label: "全部", href: hrefFor(), active: !query.status },
            ...filters.map(([status, { label }]) => ({
              label,
              href: hrefFor(status),
              active: query.status === status,
            })),
          ]}
        />
        <div className="mt-4">
          {items.length > 0 ? (
            <FileTable items={items} />
          ) : (
            <EmptyState
              icon={Files}
              title="没有文件"
              description="上传素材，或收到客户的附件后，会显示在这里。"
            />
          )}
        </div>
        <div className="mt-4">
          <Pagination
            page={query.page}
            pageCount={pageCount}
            hrefFor={(page) => hrefFor(query.status, page)}
          />
        </div>
      </section>
    </>
  );
}

function FileTable({ items }: { items: FileListItem[] }) {
  return (
    <div className="rounded-card bg-background">
      <Table label="文件列表">
        <thead>
          <TableRow>
            <TableHead>文件</TableHead>
            <TableHead>用途</TableHead>
            <TableHead numeric>大小</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>上传人</TableHead>
            <TableHead>上传时间</TableHead>
            <TableHead>操作</TableHead>
          </TableRow>
        </thead>
        <tbody>
          {items.map((file) => (
            <TableRow key={file.id}>
              <TableCell className="max-w-80 min-w-60 whitespace-normal">
                <div className="flex items-center gap-3">
                  <FileThumbnail file={file} />
                  <span className="break-all text-heading">{file.name}</span>
                </div>
              </TableCell>
              <TableCell>{uploadScenes[file.scene].label}</TableCell>
              <TableCell numeric>{formatBytes(file.size)}</TableCell>
              <TableCell>
                <StatusBadge kind="file" state={file.status} />
                {file.rejectReason ? (
                  <p className="mt-1 max-w-60 whitespace-normal">{file.rejectReason}</p>
                ) : null}
              </TableCell>
              <TableCell>{file.uploader ?? "已注销"}</TableCell>
              <TableCell>
                <DateTime value={file.createdAt} />
              </TableCell>
              <TableCell>
                <div className="-ml-3 flex items-center">
                  {file.status === "available" ? <FileLinks file={file} /> : null}
                  {file.inUse ? (
                    <span className="px-3 text-muted">使用中</span>
                  ) : (
                    <DeleteFile id={file.id} name={file.name} />
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

function FileThumbnail({ file }: { file: FileListItem }) {
  return (
    <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface">
      {file.hasThumbnail ? (
        <Image
          src={fileHref.thumbnail(file.id)}
          alt=""
          width={48}
          height={48}
          unoptimized
          className="size-full object-cover"
        />
      ) : (
        <FileText aria-hidden className="size-6 text-muted" strokeWidth={1.5} />
      )}
    </span>
  );
}

function FileLinks({ file }: { file: FileListItem }) {
  return (
    <>
      {file.previewable ? (
        <Button asChild variant="ghost" className="px-3 text-sm">
          <a href={fileHref.preview(file.id)} target="_blank" rel="noopener">
            查看<span className="sr-only">：{file.name}（在新窗口打开）</span>
          </a>
        </Button>
      ) : null}
      <DownloadLink href={fileHref.download(file.id)} name={file.name} />
    </>
  );
}
