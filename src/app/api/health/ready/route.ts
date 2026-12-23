import { connection } from "next/server";
import { checkReadiness } from "@/server/health";

/** 就绪检查：数据库可用且 Worker 心跳正常。Nginx 禁止外网访问。 */
export async function GET(): Promise<Response> {
  await connection();
  const { ready, checks } = await checkReadiness();
  return Response.json(
    { status: ready ? "ok" : "fail", checks },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
