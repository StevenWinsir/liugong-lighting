import { databaseLimits } from "@/config/limits";
import { isHeartbeatFresh } from "./heartbeat";
import { getLogger } from "./logger";

export type Readiness = {
  ready: boolean;
  checks: { database: "ok" | "fail"; worker: "ok" | "stale" | "unknown" };
};

/** 心跳存在数据库里，一次查询同时验证两项。 */
export async function checkReadiness(): Promise<Readiness> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("就绪检查查询超时")),
        databaseLimits.healthQueryTimeoutMs,
      );
    });
    const fresh = await Promise.race([isHeartbeatFresh(), timeout]);
    return { ready: fresh, checks: { database: "ok", worker: fresh ? "ok" : "stale" } };
  } catch (error) {
    getLogger().warn({ err: error }, "就绪检查失败：数据库不可用");
    return { ready: false, checks: { database: "fail", worker: "unknown" } };
  } finally {
    clearTimeout(timer);
  }
}
