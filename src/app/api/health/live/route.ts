import { connection } from "next/server";

/** 存活检查：只说明 Web 进程能响应，不检查任何外部依赖。 */
export async function GET(): Promise<Response> {
  await connection();
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
