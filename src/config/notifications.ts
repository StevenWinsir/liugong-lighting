/** 通知事件与渠道的对应关系，见 handoff 15.3。文字模板在 notification 模块。 */

/** 站外渠道。sms 只预留位置，U1 接入前没有事件使用它。 */
export const deliveryChannels = {
  email: "邮件",
  wecom: "企业微信群",
  wecomOps: "企业微信运维群",
  sms: "短信",
} as const;
export type DeliveryChannel = keyof typeof deliveryChannels;

/**
 * 投递状态。uncertain：发送途中进程被强制结束，不知道对方有没有收到。
 * 为了不重复打扰客户，不自动重发，由管理员核对后决定。
 */
export const deliveryStatuses = {
  pending: "等待发送",
  sending: "发送中",
  sent: "已发送",
  failed: "发送失败",
  uncertain: "结果不明",
} as const;
export type DeliveryStatus = keyof typeof deliveryStatuses;

type EventRule = {
  /** 站内：客户本人、工作室成员 */
  inApp: readonly ("customer" | "staff")[];
  /** 站外：邮件发给客户，群消息发到固定的群 */
  external: readonly DeliveryChannel[];
};

export const notificationEvents = {
  inquirySubmitted: { inApp: ["staff"], external: ["email", "wecom"] },
  inquiryNeedsInfo: { inApp: ["customer"], external: ["email"] },
  /** 以下三项只在站内提醒负责人；没有负责人时提醒全部管理员 */
  inquiryAssigned: { inApp: ["staff"], external: [] },
  inquirySupplemented: { inApp: ["staff"], external: [] },
  inquiryReminder: { inApp: ["staff"], external: [] },
  /** 客服在询单页发送的作品说明标准文本（R6-13） */
  worksStatement: { inApp: [], external: ["email"] },
  quoteReceived: { inApp: ["customer"], external: ["email"] },
  quoteAnswered: { inApp: ["staff"], external: ["wecom"] },
  /** 客户还没答复、快到期的报价，和已经过期的报价 */
  quoteReminder: { inApp: ["customer", "staff"], external: ["email"] },
  deliverableReview: { inApp: ["customer"], external: ["email"] },
  deliverableAnswered: { inApp: ["staff"], external: ["wecom"] },
  /** 提交审核后多日没有答复 */
  deliverableReminder: { inApp: ["customer", "staff"], external: ["email"] },
  /** 交付或里程碑临近、逾期，以及立项和人员变动，只提醒工作室 */
  projectReminder: { inApp: ["staff"], external: [] },
  /** 客户和工作室双方都可能留言，由调用方说明通知谁 */
  projectMessage: { inApp: ["customer", "staff"], external: ["email"] },
  paymentRecorded: { inApp: ["customer", "staff"], external: ["email"] },
  /** 收款临近或逾期，只提醒管理员（R8-02） */
  paymentReminder: { inApp: ["staff"], external: [] },
  /** 管理员提前或重新开放正式版，告诉客户可以下载（R8-04） */
  finalReleased: { inApp: ["customer"], external: ["email"] },
  systemFailure: { inApp: [], external: ["wecomOps"] },
} as const satisfies Record<string, EventRule>;
export type NotificationEvent = keyof typeof notificationEvents;

/** 模板参数：只放业务编号和一句摘要。 */
export type NotificationParams = {
  /** 业务编号，例如 XD20260101-001 */
  number: string;
  summary: string;
  /** 只用于作品说明：发送时的标准文本全文 */
  text?: string;
  /** 合并发送时累计的条数 */
  count?: number;
};

export const notificationPolicy = {
  /** 同一项目的留言邮件，多久内最多一封 */
  mergeWindowMinutes: 60,
  /** 同一邮箱连续几次投递失败后，提示改用电话联系 */
  mailTroubleThreshold: 2,
  webhookTimeoutMs: 10_000,
} as const;
