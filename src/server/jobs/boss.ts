import { fromDrizzle, PgBoss, type ConstructorOptions } from "pg-boss";
import { sql } from "drizzle-orm";
import { jobSchema } from "@/config/jobs";
import { getDb, type Transaction } from "../db";
import { getLogger } from "../logger";

/** 与业务共用一个连接池；结构只由 npm run db:migrate 更新，见 install.ts。 */
export function createBoss(options: ConstructorOptions = {}): PgBoss {
  const boss = new PgBoss({
    schema: jobSchema,
    db: { executeSql: (text, values) => getDb().$client.query(text, values) },
    migrate: false,
    supervise: false,
    schedule: false,
    ...options,
  });
  // 不监听的话，数据库短暂中断会让进程退出
  boss.on("error", (error) => getLogger().warn({ err: error }, "任务队列暂时不可用"));
  boss.on("warning", ({ message, data }) => getLogger().warn({ data }, `任务队列提示：${message}`));
  return boss;
}

/** 让入队与业务数据在同一事务里写入，事务回滚时任务也不存在。 */
export const inTransaction = (tx: Transaction) => ({ db: fromDrizzle(tx, sql) });

// 开发时热更新会重新执行模块，挂在 globalThis 上才能保证只有一个实例
const holder = globalThis as typeof globalThis & { __liugongJobs?: Promise<PgBoss> };

/** 只用来写入和查询任务，不领取。第一次使用时才连接。 */
export function getBoss(): Promise<PgBoss> {
  holder.__liugongJobs ??= createBoss()
    .start()
    .catch((error: unknown) => {
      holder.__liugongJobs = undefined;
      throw error;
    });
  return holder.__liugongJobs;
}

export async function closeBoss(): Promise<void> {
  const current = holder.__liugongJobs;
  holder.__liugongJobs = undefined;
  await (await current)?.stop({ graceful: false });
}
