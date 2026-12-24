import { createUpload, createUploadSchema, fileIdsSchema, getFileStates } from "@/modules/file";
import { parseInput, runApi } from "../../_data/api";

/** 申请上传，返回只能写入这一个文件的临时凭证。 */
export async function POST(request: Request): Promise<Response> {
  return runApi(request, async ({ actor }) => {
    const input: unknown = await request.json().catch(() => null);
    return createUpload(actor, parseInput(createUploadSchema, input));
  });
}

/** 查询自己上传的文件是否通过校验。 */
export async function GET(request: Request): Promise<Response> {
  return runApi(request, async ({ actor }) => {
    const ids = new URL(request.url).searchParams.get("ids")?.split(",");
    return getFileStates(actor, parseInput(fileIdsSchema, ids));
  });
}
