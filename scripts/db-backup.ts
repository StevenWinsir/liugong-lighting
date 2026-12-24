import { spawnSync } from "node:child_process";
import { getDatabaseUrl } from "@/config/env";
import { postgresEnv } from "@/server/backup";

/** 发布前的临时备份：用 pg_dump 备份到指定文件，不加密，只留在本机。定时的加密备份见 backup-daily.ts。 */
const target = process.argv[2];
if (!target) {
  console.error("用法：db-backup.ts <输出文件>");
  process.exit(1);
}

const { status, error } = spawnSync("pg_dump", ["--format=custom", `--file=${target}`], {
  stdio: "inherit",
  env: postgresEnv(getDatabaseUrl()),
});
if (error) console.error(`备份失败：${error.message}`);
process.exit(status ?? 1);
