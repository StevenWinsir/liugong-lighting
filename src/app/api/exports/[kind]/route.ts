import { routes } from "@/config/routes";
import { exportReport, exportSchema } from "@/modules/dashboard";
import { getActor, needsTwoFactorSetup } from "@/modules/identity";
import { getClientIp } from "@/server/client-ip";
import { loginRedirect, parseInput, plainFailure, xlsxResponse } from "../../../_data/api";

/** 导出 Excel。权限和审计都在业务函数里。 */
export async function GET(request: Request, { params }: RouteContext<"/api/exports/[kind]">): Promise<Response> {
  try {
    const actor = await getActor(request.headers);
    if (!actor || needsTwoFactorSetup(actor)) return loginRedirect(routes.staffLogin);
    const { searchParams } = new URL(request.url);
    const query = parseInput(exportSchema, { ...Object.fromEntries(searchParams), ...(await params) });
    return xlsxResponse(await exportReport(actor, query, getClientIp(request.headers)));
  } catch (error) {
    return plainFailure(request, error);
  }
}
