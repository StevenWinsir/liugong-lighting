import { routes } from "@/config/routes";
import { exportReport, exportSchema } from "@/modules/dashboard";
import { getActor, needsTwoFactorSetup } from "@/modules/identity";
import { getClientIp } from "@/server/client-ip";
import { parseInput, plainFailure } from "../../../_data/api";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** 导出 Excel。权限和审计都在业务函数里。 */
export async function GET(request: Request, { params }: RouteContext<"/api/exports/[kind]">): Promise<Response> {
  try {
    const actor = await getActor(request.headers);
    if (!actor || needsTwoFactorSetup(actor)) return toLogin();
    const { searchParams } = new URL(request.url);
    const query = parseInput(exportSchema, { ...(await params), ...Object.fromEntries(searchParams) });
    const { name, body } = await exportReport(actor, query, getClientIp(request.headers));
    return new Response(body, {
      headers: {
        "Content-Type": XLSX,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return plainFailure(request, error);
  }
}

const toLogin = () =>
  new Response(null, { status: 302, headers: { Location: routes.staffLogin, "Cache-Control": "no-store" } });
