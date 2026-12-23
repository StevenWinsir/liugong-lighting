import { eq, sql } from "drizzle-orm";
import { workerRuntime } from "@/config/jobs";
import { workerHeartbeats } from "@/db/schema";
import { getDb } from "./db";

/** 时间一律取数据库时钟，不受两台机器时间差影响。 */
export async function recordHeartbeat(name: string = workerRuntime.name): Promise<void> {
  await getDb()
    .insert(workerHeartbeats)
    .values({ name })
    .onConflictDoUpdate({ target: workerHeartbeats.name, set: { beatAt: sql`now()` } });
}

export async function isHeartbeatFresh(name: string = workerRuntime.name): Promise<boolean> {
  const staleSeconds = workerRuntime.heartbeatStaleMs / 1000;
  const [row] = await getDb()
    .select({
      fresh: sql<boolean>`${workerHeartbeats.beatAt} > now() - make_interval(secs => ${staleSeconds})`,
    })
    .from(workerHeartbeats)
    .where(eq(workerHeartbeats.name, name));
  return row?.fresh ?? false;
}
