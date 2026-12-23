import { pgTable, timestamp, varchar } from "drizzle-orm/pg-core";

/** 后台进程的最近心跳，供就绪检查和告警使用。每个进程名一行。 */
export const workerHeartbeats = pgTable("worker_heartbeats", {
  name: varchar("name", { length: 50 }).primaryKey(),
  beatAt: timestamp("beat_at", { withTimezone: true }).notNull().defaultNow(),
});
