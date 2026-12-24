import { completeUpload } from "@/modules/file";
import { runUploadApi } from "../../../../_data/api";
import { fileIdFrom } from "../../../../_data/file-id";

/** 浏览器传完后通知服务端开始校验。 */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/uploads/[id]/complete">,
): Promise<Response> {
  return runUploadApi(request, async (uploader) => ({
    status: await completeUpload(uploader, await fileIdFrom(params)),
  }));
}
