"use client";

import { ConfirmDialog } from "@/components/business/confirm-dialog";
import { orThrow } from "@/components/form/action-result";
import { Button } from "@/components/ui/button";
import { uploadPolicy } from "@/config/upload";
import { deleteFileAction } from "./actions";

export function DeleteFile({ id, name }: { id: string; name: string }) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" className="px-3 text-sm text-danger">
          删除<span className="sr-only">：{name}</span>
        </Button>
      }
      title={`删除“${name}”？`}
      consequence={`删除后任何人都不能再下载。文件会再保留 ${uploadPolicy.deletedFileRetentionDays} 天，之后彻底清除。`}
      actionLabel="删除文件"
      onConfirm={() => orThrow(deleteFileAction({ fileId: id }))}
    />
  );
}
