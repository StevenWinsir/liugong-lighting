import { pgTable, timestamp, varchar } from "drizzle-orm/pg-core";

/** 后台进程的最近心跳，供就绪检查和告警使用。每个进程名一行。 */
export const workerHeartbeats = pgTable("worker_heartbeats", {
  name: varchar("name", { length: 50 }).primaryKey(),
  /** 写入心跳的版本。就绪检查据此识别“新 Web 配旧 Worker”。 */
  release: varchar("release", { length: 50 }),
  beatAt: timestamp("beat_at", { withTimezone: true }).notNull().defaultNow(),
});
