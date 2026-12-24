import { removeUpload } from "@/modules/file";
import { runApi } from "../../../_data/api";
import { fileIdFrom } from "../../../_data/file-id";

/** 移除还没有提交的文件。 */
export async function DELETE(
  request: Request,
  { params }: RouteContext<"/api/uploads/[id]">,
): Promise<Response> {
  return runApi(request, async ({ actor }) => {
    await removeUpload(actor, await fileIdFrom(params));
    return null;
  });
}
