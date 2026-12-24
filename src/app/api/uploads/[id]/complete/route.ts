import { completeUpload } from "@/modules/file";
import { runApi } from "../../../../_data/api";
import { fileIdFrom } from "../../../../_data/file-id";

/** 浏览器传完后通知服务端开始校验。 */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/uploads/[id]/complete">,
): Promise<Response> {
  return runApi(request, async ({ actor }) => ({
    status: await completeUpload(actor, await fileIdFrom(params)),
  }));
}
