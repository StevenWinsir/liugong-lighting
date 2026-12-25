import { parseArgs } from "node:util";
import { getBackupConfig, getEnv } from "@/config/env";
import { createBackup, pruneBackups, uploadBackup } from "@/server/backup";
import { getLogger } from "@/server/logger";
import { sendWecom } from "@/server/wecom";

/**
 * 数据库备份：导出、加密、传到另一地域的桶、清理本机过期的备份（handoff 20.6）。
 * 由 liugong-backup.timer 每半小时执行，丢库时最多丢半小时多一点的数据（R8-T8）。任何一步失败都发运维群并以非零退出。
 */
const { values } = parseArgs({
  options: {
    directory: { type: "string", default: "/srv/liugong/backups/daily" },
    /** 只存在本机，不传异地。只在演练时使用 */
    "local-only": { type: "string" },
  },
});

try {
  const env = getEnv();
  const config = getBackupConfig();
  const certFile = values["local-only"] ?? config?.certFile;
  if (!certFile) throw new Error("没有配置 BACKUP_ 开头的变量");
  const backup = await createBackup({
    databaseUrl: env.DATABASE_URL,
    certFile,
    directory: values.directory,
    name: `liugong-${env.APP_ENV}`,
  });
  if (!values["local-only"]) await uploadBackup(config!, `${env.APP_ENV}/database`, backup);
  const removed = await pruneBackups(values.directory);
  getLogger().info(
    {
      file: backup.manifest.file,
      size: backup.manifest.size,
      tables: Object.keys(backup.manifest.tables).length,
      uploaded: !values["local-only"],
      removed: removed.length,
    },
    "数据库备份完成",
  );
} catch (error) {
  const reason = error instanceof Error ? error.message : "未知错误";
  getLogger().error({ err: error, alert: "backup_failed" }, "数据库备份失败");
  await sendWecom("ops", `【备份失败】${reason.slice(0, 300)}\n处理方法：运维手册第 5 节`).catch(
    (failure: unknown) => getLogger().error({ err: failure }, "备份失败的告警没有发出去"),
  );
  process.exitCode = 1;
}
