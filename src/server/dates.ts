import { sql } from "drizzle-orm";
import { site } from "@/config/site";

/** 业务时区的今天，取数据库时钟。 */
export const today = sql`(now() at time zone ${site.timeZone})::date`;

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: site.timeZone });

/** 业务时区的今天（或几天之后），写成 YYYY-MM-DD。只用来填表单的初始值，判断先后以数据库时钟为准。 */
export const businessDay = (offsetDays = 0): string =>
  dayFormat.format(new Date(Date.now() + offsetDays * 86_400_000));
