import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { crawlRules } from "@/config/crawling";
import { getEnv } from "@/config/env";

/** 按运行时的环境生成，不在构建时固定下来。 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return crawlRules(getEnv());
}
