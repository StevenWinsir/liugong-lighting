/** 每日备份的约定（handoff 20.6）。异地桶里保留 90 天由桶的生命周期规则负责，程序没有删除权限。 */
export const backupPolicy = {
  /** 服务器本机保留的天数 */
  localKeepDays: 30,
  uploadTimeoutMs: 10 * 60_000,
} as const;
