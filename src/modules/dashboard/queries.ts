import { sql } from "drizzle-orm";
import { dashboardLimits } from "@/config/limits";
import { site } from "@/config/site";
import { getReceivables } from "@/modules/finance";
import { authorize, type Actor } from "@/modules/identity";
import { businessDay } from "@/server/dates";
import { getDb } from "@/server/db";

export type MonthRow = {
  /** YYYY-MM */
  month: string;
  inquiries: number;
  valid: number;
  won: number;
  quoted: number;
  accepted: number;
  received: number;
  newProjects: number;
};

/** 时间换成业务时区的月份。 */
const monthOf = (column: string) => sql`to_char(${sql.raw(column)} at time zone ${sql.raw(`'${site.timeZone}'`)}, 'YYYY-MM')`;

/**
 * 截至所选月份的 12 个月，每月一行；没有数据的月份也列出，值为 0（R8-05）。
 * 各项口径见 rules.ts 的 definitions。
 */
async function monthlyFigures(lastMonth: string): Promise<MonthRow[]> {
  const last = sql`${`${lastMonth}-01`}::date`;
  const first = sql`(${last} - make_interval(months => ${dashboardLimits.months - 1}))`;
  const since = sql`(${first}::timestamp at time zone ${site.timeZone})`;
  const until = sql`((${last} + interval '1 month')::timestamp at time zone ${site.timeZone})`;
  const { rows } = await getDb().execute<Record<keyof MonthRow, string>>(sql`
    with months as (
      select to_char(value, 'YYYY-MM') as month from generate_series(${first}, ${last}, interval '1 month') as value
    ), inquiry as (
      select ${monthOf("created_at")} as month, count(*) as inquiries,
        count(*) filter (where status <> 'invalid') as valid, count(*) filter (where status = 'won') as won
      from inquiries where deleted_at is null and created_at >= ${since} and created_at < ${until} group by 1
    ), sent as (
      select ${monthOf("q.sent_at")} as month, sum(q.total) as quoted
      from quotes q
      where q.sent_at >= ${since} and q.sent_at < ${until} and q.status <> 'voided' and not exists (
        select 1 from quotes newer
        where newer.inquiry_id = q.inquiry_id and newer.version_number > q.version_number and newer.sent_at is not null
      ) group by 1
    ), deal as (
      select ${monthOf("answered_at")} as month, sum(total) as accepted
      from quotes where status = 'accepted' and answered_at >= ${since} and answered_at < ${until} group by 1
    ), income as (
      select to_char(received_on, 'YYYY-MM') as month, sum(amount) as received
      from payment_records where received_on >= ${first}::date and received_on < (${last} + interval '1 month')::date group by 1
    ), started as (
      select ${monthOf("created_at")} as month, count(*) as projects
      from projects where deleted_at is null and created_at >= ${since} and created_at < ${until} group by 1
    )
    select month, coalesce(inquiries, 0) as inquiries, coalesce(valid, 0) as valid, coalesce(won, 0) as won,
      coalesce(quoted, 0) as quoted, coalesce(accepted, 0) as accepted, coalesce(received, 0) as received,
      coalesce(projects, 0) as "newProjects"
    from months left join inquiry using (month) left join sent using (month) left join deal using (month)
      left join income using (month) left join started using (month)
    order by month`);
  return rows.map(({ month, ...figures }) => ({
    month,
    ...(Object.fromEntries(Object.entries(figures).map(([key, value]) => [key, Number(value)])) as Omit<MonthRow, "month">),
  }));
}

async function activeProjects() {
  const { rows } = await getDb().execute<Record<"pending" | "inProgress" | "paused" | "delivered", number>>(sql`
    select (count(*) filter (where status = 'pending'))::int as pending,
      (count(*) filter (where status = 'in_progress'))::int as "inProgress",
      (count(*) filter (where status = 'paused'))::int as paused,
      (count(*) filter (where status = 'delivered'))::int as delivered
    from projects where deleted_at is null and status in ('pending', 'in_progress', 'paused', 'delivered')`);
  return rows[0]!;
}

/** 经营看板。只有管理员能看：里面有报价和收款金额。 */
export async function getDashboard(actor: Actor, requested?: string) {
  authorize(actor, "finance.manage");
  const thisMonth = businessDay().slice(0, 7);
  const month = requested && requested < thisMonth ? requested : thisMonth;
  const [months, projects, receivables] = await Promise.all([
    monthlyFigures(month),
    activeProjects(),
    getReceivables(actor),
  ]);
  return { month, thisMonth, months, current: months.at(-1)!, projects, receivables };
}
export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

/** 转化率：已成交除以有效询单。没有有效询单时算不出来，返回 null。 */
export const conversionOf = ({ valid, won }: Pick<MonthRow, "valid" | "won">): number | null =>
  valid === 0 ? null : won / valid;
