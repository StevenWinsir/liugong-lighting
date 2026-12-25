/** 数据库备份的约定（handoff 20.6）。异地桶里保留 90 天由桶的生命周期规则负责，程序没有删除权限。 */
export const backupPolicy = {
  /** 每半小时备份一次（liugong-backup.timer）。本机这段时间内的全部保留 */
  localKeepAllHours: 48,
  /** 更早的每天留一份，保留的天数 */
  localKeepDays: 30,
  uploadTimeoutMs: 10 * 60_000,
} as const;
