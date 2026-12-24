import { parseArgs } from "node:util";
import { getDatabaseUrl } from "@/config/env";
import { restoreBackup } from "@/server/backup";

const usage = `用法：npm run backup:restore -- --file 备份文件.dump.cms --key 私钥文件 --database 空的新库名

把数据库备份恢复到 DATABASE_URL 所在服务器上的一个空库，并逐表核对行数。备份的 .json 说明要放在同一个文件夹。
不会动正在使用的库。核对无误后，把 app.env 里的库名换成新库，再重启两个服务。`;

const { values } = parseArgs({
  options: { file: { type: "string" }, key: { type: "string" }, database: { type: "string" } },
});
const { file, key, database } = values;

if (!file || !key || !database) {
  console.error(usage);
  process.exitCode = 1;
} else {
  try {
    const report = await restoreBackup({ file, keyFile: key, databaseUrl: getDatabaseUrl(), database });
    console.log(`备份时间 ${report.createdAt}，恢复用时 ${report.seconds} 秒，共 ${report.tables} 张表、${report.rows} 行。`);
    if (report.mismatches.length > 0) {
      console.error(`与备份时不一致：\n${report.mismatches.join("\n")}`);
      process.exitCode = 1;
    } else {
      console.log("每张表的行数都与备份时一致。");
    }
  } catch (error) {
    console.error(`恢复失败：${error instanceof Error ? error.message : "未知错误"}`);
    process.exitCode = 1;
  }
}
