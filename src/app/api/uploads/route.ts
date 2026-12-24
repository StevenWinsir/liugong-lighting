import { messages } from "@/config/messages";
import { createUpload, createUploadSchema, fileIdsSchema, getFileStates } from "@/modules/file";
import { attachmentUploadSchema, createAttachmentUpload } from "@/modules/inquiry";
import { createDeliverableUpload, deliverableUploadSchema } from "@/modules/project";
import { AppError } from "@/server/errors";
import { parseInput, runUploadApi } from "../../_data/api";

/** 申请上传，返回只能写入这一个文件的临时凭证。带询单或成果编号的直接传到它名下。 */
export async function POST(request: Request): Promise<Response> {
  return runUploadApi(request, async (uploader) => {
    const input: unknown = await request.json().catch(() => null);
    if (typeof input === "object" && input !== null && "inquiryId" in input) {
      return createAttachmentUpload(uploader, parseInput(attachmentUploadSchema, input));
    }
    if ("permit" in uploader) throw new AppError("not_found", messages.targetNotFound);
    if (typeof input === "object" && input !== null && "deliverableId" in input) {
      return createDeliverableUpload(uploader, parseInput(deliverableUploadSchema, input));
    }
    return createUpload(uploader, parseInput(createUploadSchema, input));
  });
}

/** 查询自己上传的文件是否通过校验。 */
export async function GET(request: Request): Promise<Response> {
  return runUploadApi(request, async (uploader) => {
    const ids = new URL(request.url).searchParams.get("ids")?.split(",");
    return getFileStates(uploader, parseInput(fileIdsSchema, ids));
  });
}
