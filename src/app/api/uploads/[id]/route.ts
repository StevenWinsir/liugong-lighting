import { withdrawUpload } from "@/modules/inquiry";
import { runUploadApi } from "../../../_data/api";
import { fileIdFrom } from "../../../_data/file-id";

/** 移除还没有提交的文件，或撤回刚传到询单的附件。 */
export async function DELETE(
  request: Request,
  { params }: RouteContext<"/api/uploads/[id]">,
): Promise<Response> {
  return runUploadApi(request, async (uploader) => {
    await withdrawUpload(uploader, await fileIdFrom(params));
    return null;
  });
}
