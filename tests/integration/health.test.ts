import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { workerHeartbeats } from "@/db/schema";
import { closeDb, getDb } from "@/server/db";
import { checkReadiness } from "@/server/health";
import { recordHeartbeat } from "@/server/heartbeat";

beforeEach(async () => {
  await getDb().delete(workerHeartbeats);
});
afterAll(closeDb);

describe("就绪检查", () => {
  it("没有心跳时未就绪，写入心跳后就绪", async () => {
    expect(await checkReadiness()).toEqual({
      ready: false,
      checks: { database: "ok", worker: "stale" },
    });
    await recordHeartbeat();
    expect((await checkReadiness()).ready).toBe(true);
  });

  it("心跳过期后未就绪，重新写入后恢复", async () => {
    await recordHeartbeat();
    await getDb()
      .update(workerHeartbeats)
      .set({ beatAt: sql`now() - interval '10 minutes'` });
    expect((await checkReadiness()).checks.worker).toBe("stale");
    await recordHeartbeat();
    expect((await checkReadiness()).ready).toBe(true);
  });

  it("心跳来自其他版本的 Worker 时未就绪", async () => {
    await recordHeartbeat();
    await getDb().update(workerHeartbeats).set({ release: "old-release" });
    expect((await checkReadiness()).checks.worker).toBe("stale");
  });
});
