import { sql } from "drizzle-orm";
import { site } from "@/config/site";

/** 业务时区的今天，取数据库时钟。 */
export const today = sql`(now() at time zone ${site.timeZone})::date`;

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: site.timeZone });

/** 业务时区的今天（或几天之后），写成 YYYY-MM-DD。只用来填表单的初始值，判断先后以数据库时钟为准。 */
export const businessDay = (offsetDays = 0): string =>
  dayFormat.format(new Date(Date.now() + offsetDays * 86_400_000));

const timeFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: site.timeZone,
  dateStyle: "short",
  timeStyle: "short",
});

/** 业务时区的时间，写成 YYYY-MM-DD HH:MM，用在导出的文件里。 */
export const formatBusinessTime = (value: Date): string => timeFormat.format(value);
