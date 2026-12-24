"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { deleteFile, fileIdSchema } from "@/modules/file";
import { runAction } from "../../_data/action";
import { requireStaff } from "../../_data/session";

const deleteSchema = z.object({ fileId: fileIdSchema });

// 权限由业务函数检查，见 src/modules/file/queries.ts。
export async function deleteFileAction(input: unknown) {
  return runAction(deleteSchema, input, async ({ fileId }, { ip }) => {
    await deleteFile(await requireStaff(), fileId, ip);
    refresh();
    return null;
  });
}
