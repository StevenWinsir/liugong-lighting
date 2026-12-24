import { and, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import { businessDefaults } from "@/config/business";
import { site } from "@/config/site";
import { deliverables, deliverableVersions, projects } from "@/db/schema";
import { today } from "@/server/dates";

/**
 * 正式版什么时候开放给客户（handoff 10.6、D4、D7）。下载、收款和项目三处都用同一份条件，
 * 放在最底层的文件模块，避免各写一遍后不一致。查询必须已连接 projects。
 */

/** 款项已结清：登记了合同，并且实收合计达到合同金额。没有登记合同的不算结清。 */
export const isSettled = (): SQL<boolean> => sql<boolean>`exists (
  select 1 from contracts c
  where c.project_id = ${projects}.id and c.amount <= (
    select coalesce(sum(r.amount), 0) from payment_records r
    join payment_plans p on p.id = r.plan_id where p.contract_id = c.id
  ))`;

const hasRelease = (condition: SQL): SQL<boolean> => sql<boolean>`exists (
  select 1 from final_releases f
  where f.project_id = ${projects}.id and f.revoked_at is null and ${condition})`;

/** 管理员提前放行，还没有收回。 */
export const isReleased = (): SQL<boolean> =>
  hasRelease(sql`(f.until is null or f.until >= ${today})`);

/** 完结后保留几个月，过期后要由管理员重新开放（D7）。 */
export const retainedUntil = (): SQL<string | null> => sql<string | null>`case when ${projects.status} = 'completed'
  then to_char((${projects.statusChangedAt} at time zone ${site.timeZone})::date + make_interval(months => ${businessDefaults.downloadRetentionMonths}), 'YYYY-MM-DD') end`;
const withinRetention = (): SQL => sql`coalesce(${retainedUntil()}::date >= ${today}, true)`;

/** 这个项目的正式版现在开放：结清或放行，并且没有过保留期；或者过期后重新开放的那几天。 */
export const isProjectOpen = (): SQL<boolean> =>
  sql<boolean>`((${isSettled()} or ${isReleased()}) and ${withinRetention()} or ${hasRelease(sql`f.until >= ${today}`)})`;

/**
 * 可以给客户的正式版：成果已确认，并且是确认的那一版。之前的版本已被替代，不提供。
 * 查询必须已连接 deliverables 和 deliverable_versions。
 */
export const isApprovedVersion = (): SQL =>
  and(
    eq(deliverables.status, "approved"),
    isNotNull(deliverableVersions.submittedAt),
    sql`${deliverableVersions.versionNumber} = (
      select max(v.version_number) from deliverable_versions v
      where v.deliverable_id = ${deliverables}.id and v.submitted_at is not null)`,
  )!;
