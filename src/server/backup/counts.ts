import type { Client } from "pg";

export type TableCounts = Record<string, number>;

/** 全部业务表和任务表的行数。 */
export async function countRows(client: Client): Promise<TableCounts> {
  const { rows } = await client.query<{ name: string; identifier: string }>(`
    select n.nspname || '.' || c.relname as name, format('%I.%I', n.nspname, c.relname) as identifier
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname <> 'information_schema' and n.nspname !~ '^pg_'
    order by 1`);
  const counts: TableCounts = {};
  for (const { name, identifier } of rows) {
    const { rows: found } = await client.query<{ total: string }>(`select count(*) as total from ${identifier}`);
    counts[name] = Number(found[0]!.total);
  }
  return counts;
}
