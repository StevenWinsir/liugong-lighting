import { sql } from "drizzle-orm";
import { jobs, jobSchema, type JobName } from "@/config/jobs";
import { listLimits } from "@/config/limits";
import { getDb, type Transaction } from "../db";
import { getBoss, inTransaction } from "./boss";

/** 后台页面上的四个分组，对应 pg-boss 的内部状态。 */
const stateGroups = {
  failed: ["failed"],
  waiting: ["created", "retry"],
  active: ["active"],
  completed: ["completed"],
} as const;
export type JobGroup = keyof typeof stateGroups;

export type JobSummary = {
  id: string;
  name: JobName;
  /** 已经执行的次数 */
  attempts: number;
  createdAt: Date;
  /** 等待中的任务最早何时执行 */
  startAfter: Date;
  finishedAt: Date | null;
  error: string | null;
};

// 只读查询 pg-boss 的任务表：它的接口不支持跨队列分页。升级 pg-boss 时由集成测试检查列名是否变化。
const jobTable = sql.raw(`${jobSchema}.job`);
const list = (values: readonly string[]) =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
const known = list(Object.keys(jobs));

export async function countJobs(): Promise<Record<JobGroup, number>> {
  const { rows } = await getDb().execute<{ state: string; count: number }>(
    sql`select state::text, count(*)::int as count from ${jobTable} where name in (${known}) group by state`,
  );
  const counts = new Map(rows.map((row) => [row.state, row.count]));
  return Object.fromEntries(
    Object.entries(stateGroups).map(([group, states]) => [
      group,
      states.reduce((sum, state) => sum + (counts.get(state) ?? 0), 0),
    ]),
  ) as Record<JobGroup, number>;
}

export async function listJobs(group: JobGroup, page: number): Promise<JobSummary[]> {
  const { rows } = await getDb().execute<{
    id: string;
    name: JobName;
    attempts: number;
    created_on: string;
    start_after: string;
    completed_on: string | null;
    error: string | null;
  }>(sql`
    select id, name, retry_count + (state <> 'created')::int as attempts,
      created_on, start_after, completed_on, output->>'message' as error
    from ${jobTable}
    where name in (${known}) and state::text in (${list(stateGroups[group])})
    order by coalesce(completed_on, created_on) desc, id
    limit ${listLimits.pageSize} offset ${(page - 1) * listLimits.pageSize}
  `);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    attempts: row.attempts,
    createdAt: new Date(row.created_on),
    startAfter: new Date(row.start_after),
    finishedAt: row.completed_on ? new Date(row.completed_on) : null,
    error: row.error,
  }));
}

/** 把一个失败的任务重新排队，返回任务名称；任务不存在或不是失败状态时返回 null。 */
export async function requeueJob(tx: Transaction, id: string): Promise<JobName | null> {
  const { rows } = await tx.execute<{ name: JobName }>(
    sql`select name from ${jobTable} where id = ${id} and state = 'failed' and name in (${known}) for update`,
  );
  const name = rows[0]?.name;
  if (!name) return null;
  await (await getBoss()).retry(name, id, inTransaction(tx));
  return name;
}
