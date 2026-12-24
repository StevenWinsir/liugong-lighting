import { messages } from "@/config/messages";
import { createThumbnail } from "@/modules/file";
import { getActor } from "@/modules/identity";
import { AppError } from "@/server/errors";
import { plainFailure } from "../../../../_data/api";
import { fileIdFrom } from "../../../../_data/file-id";

/** 私有图片的缩略图，size=large 为审核稿大图。每次都检查权限，不缓存。 */
export async function GET(
  request: Request,
  { params }: RouteContext<"/api/files/[id]/thumbnail">,
): Promise<Response> {
  try {
    const actor = await getActor(request.headers);
    if (!actor) throw new AppError("unauthenticated", messages.targetNotFound);
    const size = new URL(request.url).searchParams.get("size") === "large" ? "large" : "small";
    const result = await createThumbnail(actor, await fileIdFrom(params), size);
    const headers = { "Cache-Control": "no-store" };
    if ("redirect" in result) {
      return new Response(null, { status: 302, headers: { ...headers, Location: result.redirect } });
    }
    return new Response(new Uint8Array(result.body), {
      headers: { ...headers, "Content-Type": "image/webp" },
    });
  } catch (error) {
    return plainFailure(request, error);
  }
}
