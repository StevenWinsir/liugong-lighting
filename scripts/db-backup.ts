import { spawnSync } from "node:child_process";
import { getDatabaseUrl } from "@/config/env";

/** 用 pg_dump 备份到指定文件。密码经环境传递，不出现在进程列表里。 */
const target = process.argv[2];
if (!target) {
  console.error("用法：db-backup.ts <输出文件>");
  process.exit(1);
}

const url = new URL(getDatabaseUrl());
const { status, error } = spawnSync("pg_dump", ["--format=custom", `--file=${target}`], {
  stdio: "inherit",
  env: {
    NODE_ENV: "production",
    PATH: "/usr/local/bin:/usr/bin:/bin",
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    ...(url.searchParams.has("sslmode") && { PGSSLMODE: url.searchParams.get("sslmode")! }),
  },
});
if (error) console.error(`备份失败：${error.message}`);
process.exit(status ?? 1);
