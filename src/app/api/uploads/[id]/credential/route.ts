import { renewUpload } from "@/modules/file";
import { runApi } from "../../../../_data/api";
import { fileIdFrom } from "../../../../_data/file-id";

/** 续签临时凭证，仍然只能写原来的路径。 */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/uploads/[id]/credential">,
): Promise<Response> {
  return runApi(request, async ({ actor }) => renewUpload(actor, await fileIdFrom(params)));
}
