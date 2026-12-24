import type { Role } from "./routes";

export type Subject = Role | "guest";

/**
 * 可以操作的范围。own：自己名下的；assigned：自己负责或参与的；all：全部。
 * 没有列出的角色一律不可。
 */
export type Scope = "all" | "own" | "assigned";

/** 权限矩阵，与 handoff 12.2 逐行对应。判断逻辑在 identity 模块。 */
export const permissionMatrix = {
  "site.view": { guest: "all", customer: "all", designer: "all", admin: "all" },
  "inquiry.submit": { guest: "all", customer: "own" },
  /** 代客户录入 */
  "inquiry.createForCustomer": { admin: "all" },
  "inquiry.view": { customer: "own", designer: "all", admin: "all" },
  "contact.view": { customer: "own", designer: "assigned", admin: "all" },
  /** 改资料、跟进、发作品说明：负责人和管理员（handoff 10.2） */
  "inquiry.handle": { designer: "assigned", admin: "all" },
  /** 看报价。客户只看得到已经发给自己的，草稿不可见 */
  "quote.view": { customer: "own", designer: "all", admin: "all" },
  "quote.draft": { designer: "all", admin: "all" },
  "quote.send": { admin: "all" },
  /** 只能由客户本人操作，管理员也不能代点 */
  "quote.answer": { customer: "own" },
  /** 立项后的计划、成员、状态，以及登记线下确认 */
  "project.manage": { admin: "all" },
  "project.view": { customer: "own", designer: "assigned", admin: "all" },
  "deliverable.upload": { designer: "assigned", admin: "all" },
  /** 只能由客户本人操作，管理员也不能代点 */
  "deliverable.approve": { customer: "own" },
  "source.release": { admin: "all" },
  "finance.view": { customer: "own", admin: "all" },
  "finance.manage": { admin: "all" },
  "content.manage": { admin: "all" },
  "member.manage": { admin: "all" },
  "audit.view": { admin: "all" },
  /** 客户档案：客户只看和改自己的 */
  "profile.manage": { customer: "own", admin: "all" },
} as const satisfies Record<string, Partial<Record<Subject, Scope>>>;

export type Ability = keyof typeof permissionMatrix;
