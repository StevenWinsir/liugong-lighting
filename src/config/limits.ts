/** 登录、邮件与基础设施的阈值，见 handoff 第 13 章。 */
export const loginLimits = {
  codeLength: 6,
  codeTtlMinutes: 10,
  codeMaxAttempts: 3,
  codeResendSeconds: 60,
  codesPerEmailPerDay: 10,
  codesPerIpPerHour: 20,
  customerSessionDays: 30,
  staffPasswordMinLength: 12,
  staffMaxFailures: 5,
  staffLockMinutes: 15,
  staffSessionHours: 12,
  /** 有效期用掉这么多天后才续期，避免每次访问都写库 */
  customerSessionRenewDays: 1,
  /** 设置密码链接的有效时长 */
  staffInviteHours: 24,
  /** 输入密码后，多久内要完成两步验证 */
  twoFactorStepMinutes: 10,
} as const;

export const mailLimits = {
  sendTimeoutMs: 10_000,
  /** 主通道连续失败达到次数后，在冷却时间内直接使用备用通道 */
  primaryMaxFailures: 3,
  primaryCooldownMs: 5 * 60_000,
} as const;

export const databaseLimits = {
  poolMax: 10,
  connectTimeoutMs: 3_000,
  idleTimeoutMs: 30_000,
  /** 就绪检查里单次查询的上限，数据库卡住时也要尽快给出结论 */
  healthQueryTimeoutMs: 2_000,
} as const;

/** 申请上传的限流（handoff 16.1）。续签凭证不计数，见 14.2 第 4 步。 */
export const uploadLimits = {
  filesPerUserPerHour: 300,
} as const;

/** 列表一律服务端分页（handoff 4.4）。 */
export const listLimits = { pageSize: 20 } as const;
