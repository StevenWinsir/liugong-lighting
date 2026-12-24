import { routes } from "@/config/routes";
import { createDownload } from "@/modules/file";
import { getActor } from "@/modules/identity";
import { getClientIp } from "@/server/client-ip";
import { plainFailure } from "../../../../_data/api";
import { fileIdFrom } from "../../../../_data/file-id";

/** 检查权限、写下载记录，再跳转到短时链接。mode=inline 时在浏览器中直接打开。 */
export async function GET(
  request: Request,
  { params }: RouteContext<"/api/files/[id]/download">,
): Promise<Response> {
  try {
    const { searchParams } = new URL(request.url);
    const actor = await getActor(request.headers);
    if (!actor) return redirectTo(routes.login);
    const url = await createDownload(actor, await fileIdFrom(params), {
      mode: searchParams.get("mode") === "inline" ? "inline" : "attachment",
      ip: getClientIp(request.headers),
    });
    return redirectTo(url);
  } catch (error) {
    return plainFailure(request, error);
  }
}

/** 不用 Response.redirect：它要求完整网址，站内跳转会暴露内部端口。 */
const redirectTo = (location: string) =>
  new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
