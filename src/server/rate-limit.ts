import { createHash } from "node:crypto";
import { eq, lte, sql } from "drizzle-orm";
import { rateLimits } from "@/db/schema";
import { getDb, type Database, type Transaction } from "./db";
import { AppError } from "./errors";

export type RateLimitRule = {
  /** 限制的用途和对象，例如 login-code:email:邮箱。入库前取哈希 */
  key: string;
  max: number;
  windowSeconds: number;
  /** 超限时的提示，参数为多少秒后可以再试 */
  message: (retryAfterSeconds: number) => string;
};

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/**
 * 计一次数，返回当前次数和多少秒后重置。时间取数据库时钟，重启不清零。
 * 默认窗口从第一次开始计时；extend 为真时，未达上限的每一次都会把窗口顺延。
 */
async function hit(
  db: Database | Transaction,
  { key, max, windowSeconds }: RateLimitRule,
  extend = false,
): Promise<{ count: number; retryAfterSeconds: number }> {
  const renewed = sql`now() + make_interval(secs => ${windowSeconds})`;
  const expired = sql`${rateLimits.expiresAt} <= now()`;
  const renew = extend ? sql`${expired} or ${rateLimits.count} < ${max}` : expired;
  const [row] = await db
    .insert(rateLimits)
    .values({ key: hashKey(key), count: 1, expiresAt: renewed })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        expiresAt: sql`case when ${renew} then ${renewed} else ${rateLimits.expiresAt} end`,
      },
    })
    .returning({
      count: rateLimits.count,
      retryAfterSeconds: sql<number>`ceil(extract(epoch from ${rateLimits.expiresAt} - now()))::int`,
    });
  return row!;
}

function assertWithin(rule: RateLimitRule, hit: { count: number; retryAfterSeconds: number }) {
  if (hit.count > rule.max) throw new AppError("rate_limited", rule.message(hit.retryAfterSeconds));
}

/**
 * 同时检查多条限制，全部通过才计数。任何一条超限时整体回滚，被拒绝的请求不占用其他限额。
 * rules 的顺序要固定，先写范围小的（邮箱），再写范围大的（IP），避免互相等待。
 * 传入事务时与业务数据一起提交：业务没有保存成功就不计数。
 */
export async function enforceRateLimits(
  rules: readonly RateLimitRule[],
  tx?: Transaction,
): Promise<void> {
  if (!tx) return getDb().transaction((own) => enforceRateLimits(rules, own));
  for (const rule of rules) assertWithin(rule, await hit(tx, rule));
}

/**
 * 连续失败锁定：先占用一次机会再校验密码，并发请求也不能多试。校验成功后调用 clearRateLimit。
 * 每次占用都把有效期顺延，因此锁定从最后一次允许的尝试算起；锁定期间的尝试不再顺延。
 */
export async function reserveAttempt(rule: RateLimitRule): Promise<void> {
  assertWithin(rule, await hit(getDb(), rule, true));
}

export async function clearRateLimit(key: string): Promise<void> {
  await getDb()
    .delete(rateLimits)
    .where(eq(rateLimits.key, hashKey(key)));
}

/** 删除已经过期的计数，返回条数。过期的计数本来就不生效，删除只为节省空间。 */
export async function purgeExpiredRateLimits(): Promise<number> {
  const { rowCount } = await getDb()
    .delete(rateLimits)
    .where(lte(rateLimits.expiresAt, sql`now()`));
  return rowCount ?? 0;
}
