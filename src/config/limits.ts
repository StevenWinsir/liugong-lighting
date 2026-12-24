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

/** 提交需求的防刷与防重（handoff 16.1、R6-04）。handoff 没有给出次数，为默认值。 */
export const inquiryLimits = {
  perEmailPerDay: 5,
  perIpPerHour: 10,
  /** 打开表单到提交的最短时间，更快的按程序提交处理 */
  minFillSeconds: 3,
  /** 同一邮箱、内容完全相同的提交，多久内视为重复 */
  duplicateWindowMinutes: 30,
  /** 未登录时的附件上传许可有效期 */
  uploadPermitHours: 24,
  /** 没提交完的表单在客户浏览器里保留的天数 */
  draftDays: 7,
  /** 待补充资料超过这么多天，提醒负责人（10.2） */
  awaitingInfoReminderDays: 7,
} as const;

/** 报价的数量上限与提醒时间。handoff 没有给出，为默认值。 */
export const quoteLimits = {
  maxItems: 60,
  maxMilestones: 8,
  maxValidDays: 180,
  maxRevisions: 20,
  /** 单价、优惠的上限，单位为分（1 亿元），防止多打几位 */
  maxAmountFen: 10_000_000_000,
  maxQuantity: 1_000_000,
  /** 还剩这么多天到期时，提醒客户和负责人（R7-12） */
  expiringReminderDays: 3,
} as const;

/** 项目协作的数量上限与提醒时间。handoff 没有给出，为默认值。 */
export const projectLimits = {
  maxMilestones: 20,
  maxMembers: 20,
  maxDeliverables: 100,
  /** 客户一次最多写几条修改意见 */
  maxComments: 30,
  /** 成果提交审核后，超过这么多天没有答复就提醒（R7-12） */
  reviewReminderDays: 3,
  /** 距计划日期还有这么多天时，提醒项目负责人（R7-12） */
  deliveryReminderDays: 3,
  /** 每人每小时最多写多少条留言 */
  messagesPerHour: 60,
} as const;

/** 合同与收款的上限和提醒时间。handoff 没有给出，为默认值。 */
export const financeLimits = {
  maxPlans: 20,
  maxContractFiles: 10,
  /** 距应收日期还有这么多天时，提醒管理员；逾期后再提醒一次（R8-02） */
  dueReminderDays: 3,
  /** 项目完结超过保留期后，重新开放下载一次默认开放几天（D7） */
  reopenDays: 30,
} as const;

/** 看板一次显示几个月。 */
export const dashboardLimits = { months: 12 } as const;

/** 一次最多导出多少行，超过时要求缩小日期范围，避免占满内存（R8-06）。 */
export const exportLimits = { maxRows: 50_000 } as const;

/** 列表一律服务端分页（handoff 4.4）。 */
export const listLimits = { pageSize: 20 } as const;
