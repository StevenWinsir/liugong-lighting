import { eq, sql } from "drizzle-orm";
import { workerRuntime } from "@/config/jobs";
import { workerHeartbeats } from "@/db/schema";
import { getDb } from "./db";
import { getRelease } from "./release";

/** 时间一律取数据库时钟，不受两台机器时间差影响。 */
export async function recordHeartbeat(name: string = workerRuntime.name): Promise<void> {
  const release = getRelease();
  await getDb()
    .insert(workerHeartbeats)
    .values({ name, release })
    .onConflictDoUpdate({ target: workerHeartbeats.name, set: { release, beatAt: sql`now()` } });
}

/** 心跳未过期，且来自与当前进程相同的版本。发布后 Worker 起不来时，旧心跳不能算数。 */
export async function isHeartbeatFresh(name: string = workerRuntime.name): Promise<boolean> {
  const staleSeconds = workerRuntime.heartbeatStaleMs / 1000;
  const [row] = await getDb()
    .select({
      fresh: sql<boolean>`${workerHeartbeats.beatAt} > now() - make_interval(secs => ${staleSeconds})
        and ${workerHeartbeats.release} is not distinct from ${getRelease()}::varchar`,
    })
    .from(workerHeartbeats)
    .where(eq(workerHeartbeats.name, name));
  return row?.fresh ?? false;
}
