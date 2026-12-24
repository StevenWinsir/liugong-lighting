import { removeUpload } from "@/modules/file";
import { releaseAttachment } from "@/modules/inquiry";
import { releaseDeliverableFile } from "@/modules/project";
import { runUploadApi } from "../../../_data/api";
import { fileIdFrom } from "../../../_data/file-id";

/** 移除还没有提交的文件，或撤回刚传到询单、成果名下的文件。 */
export async function DELETE(
  request: Request,
  { params }: RouteContext<"/api/uploads/[id]">,
): Promise<Response> {
  return runUploadApi(request, async (uploader) => {
    await removeUpload(
      uploader,
      await fileIdFrom(params),
      async (tx, fileId) =>
        (await releaseAttachment(tx, fileId)) || (await releaseDeliverableFile(tx, fileId)),
    );
    return null;
  });
}
