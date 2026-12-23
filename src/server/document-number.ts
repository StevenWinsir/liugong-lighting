import { sql } from "drizzle-orm";
import type { documentPrefixes } from "@/config/business";
import { site } from "@/config/site";
import { documentCounters } from "@/db/schema";
import type { Transaction } from "./db";

type Prefix = (typeof documentPrefixes)[keyof typeof documentPrefixes];

/**
 * 生成业务编号：前缀加日期加当日流水，例如 XD20260105001，流水超过 999 时自然变为四位。
 * 日期按 Asia/Shanghai，取数据库时钟。同一天的编号由行锁排队，因此要放在事务靠后的位置，减少等待；
 * 事务回滚时编号一并退回，不会跳号。
 */
export async function nextDocumentNumber(tx: Transaction, prefix: Prefix): Promise<string> {
  const [row] = await tx
    .insert(documentCounters)
    .values({ prefix, day: sql`(now() at time zone ${site.timeZone})::date`, lastNumber: 1 })
    .onConflictDoUpdate({
      target: [documentCounters.prefix, documentCounters.day],
      set: { lastNumber: sql`${documentCounters.lastNumber} + 1` },
    })
    .returning({ day: documentCounters.day, number: documentCounters.lastNumber });
  return `${prefix}${row!.day.replaceAll("-", "")}${String(row!.number).padStart(3, "0")}`;
}
