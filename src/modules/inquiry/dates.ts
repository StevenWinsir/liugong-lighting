import { sql } from "drizzle-orm";
import { site } from "@/config/site";

/** 业务时区的今天，取数据库时钟。 */
export const today = sql`(now() at time zone ${site.timeZone})::date`;
