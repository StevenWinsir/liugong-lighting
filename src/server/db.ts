import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getDatabaseUrl } from "@/config/env";
import { databaseLimits } from "@/config/limits";
import * as schema from "@/db/schema";
import { getLogger } from "./logger";

export type Database = NodePgDatabase<typeof schema> & { $client: Pool };

/** 只有事务内部才能拿到的对象。审计、状态历史、编号生成都要求传入它，以保证与业务数据同事务。 */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

type Connection = { pool: Pool; db: Database };

// 开发时热更新会重新执行模块，挂在 globalThis 上才能保证只有一个连接池
const holder = globalThis as typeof globalThis & { __liugongDb?: Connection };

function connect(): Connection {
  const pool = new Pool({
    connectionString: getDatabaseUrl(),
    max: databaseLimits.poolMax,
    connectionTimeoutMillis: databaseLimits.connectTimeoutMs,
    idleTimeoutMillis: databaseLimits.idleTimeoutMs,
  });
  // 不监听的话，数据库重启时空闲连接的报错会直接让进程退出
  pool.on("error", (error) => getLogger().warn({ err: error }, "数据库空闲连接断开"));
  return { pool, db: drizzle(pool, { schema }) };
}

export function getDb(): Database {
  holder.__liugongDb ??= connect();
  return holder.__liugongDb.db;
}

export async function closeDb(): Promise<void> {
  const current = holder.__liugongDb;
  holder.__liugongDb = undefined;
  await current?.pool.end();
}
