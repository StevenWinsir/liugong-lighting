/** 功能开关的默认值，数据库中的站点设置可以覆盖。 */
export const featureDefaults = {
  /** 提交需求须先验证邮箱，遇到大量垃圾提交时临时打开（handoff 13.3） */
  inquiryRequiresVerifiedEmail: false,
} as const;
