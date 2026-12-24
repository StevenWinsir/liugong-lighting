import "server-only";
import { messages } from "@/config/messages";
import { fileIdSchema } from "@/modules/file";
import { AppError } from "@/server/errors";

/** 网址里的文件编号。格式不对与查不到的结果一样，都是不存在。 */
export async function fileIdFrom(params: Promise<{ id: string }>): Promise<string> {
  const parsed = fileIdSchema.safeParse((await params).id);
  if (!parsed.success) throw new AppError("not_found", messages.targetNotFound);
  return parsed.data;
}
