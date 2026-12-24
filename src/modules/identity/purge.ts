import { lte, sql } from "drizzle-orm";
import { sessions, verifications } from "@/db/schema";
import { getDb } from "@/server/db";

/** 删除过期的会话和验证记录（handoff 15.1）。它们已经不生效，只占空间。 */
export async function purgeExpiredCredentials(): Promise<{ sessions: number; verifications: number }> {
  const db = getDb();
  const expiredSessions = await db.delete(sessions).where(lte(sessions.expiresAt, sql`now()`));
  const expiredVerifications = await db
    .delete(verifications)
    .where(lte(verifications.expiresAt, sql`now()`));
  return {
    sessions: expiredSessions.rowCount ?? 0,
    verifications: expiredVerifications.rowCount ?? 0,
  };
}
