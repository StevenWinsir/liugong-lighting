import { routes } from "@/config/routes";
import { getActor } from "@/modules/identity";
import { exportPersonalData } from "@/modules/privacy";
import { getClientIp } from "@/server/client-ip";
import { loginRedirect, plainFailure, xlsxResponse } from "../../_data/api";

/** 客户下载自己的个人信息副本（R8-07）。只能下载自己的，没有别人的编号可传。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const actor = await getActor(request.headers);
    if (!actor) return loginRedirect(routes.login);
    return xlsxResponse(await exportPersonalData(actor, getClientIp(request.headers)));
  } catch (error) {
    return plainFailure(request, error);
  }
}
