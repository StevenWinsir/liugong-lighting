import { messages } from "@/config/messages";
import { permissionMatrix, type Ability, type Scope, type Subject } from "@/config/permissions";
import type { Role } from "@/config/routes";
import { AppError } from "@/server/errors";
import { getLogger } from "@/server/logger";

/** 当前操作的人。访客用 null 表示。 */
export type Actor = {
  userId: string;
  sessionId: string;
  email: string;
  name: string;
  role: Role;
  twoFactorEnabled: boolean;
};

/** 操作人与对象的关系。只有权限范围是 own 或 assigned 时才需要。 */
export type Relation = {
  /** 对象属于这位客户 */
  own?: boolean;
  /** 设计师负责或参与该对象 */
  assigned?: boolean;
};

/** 管理员必须先开启两步验证，未开启前只能浏览官网（handoff 13.2）。 */
export const needsTwoFactorSetup = (actor: Pick<Actor, "role" | "twoFactorEnabled">) =>
  actor.role === "admin" && !actor.twoFactorEnabled;

/** 谁做什么事的权限范围，null 表示不允许。查询时用它决定数据库的归属条件。 */
export function scopeOf(actor: Actor | null, ability: Ability): Scope | null {
  if (actor && needsTwoFactorSetup(actor) && ability !== "site.view") return null;
  const subject: Subject = actor?.role ?? "guest";
  const scopes: Partial<Record<Subject, Scope>> = permissionMatrix[ability];
  return scopes[subject] ?? null;
}

/** 谁、做什么、对哪个对象，得出允许或拒绝。全站只有这一个判断入口。 */
export function can(actor: Actor | null, ability: Ability, relation: Relation = {}): boolean {
  const scope = scopeOf(actor, ability);
  if (scope === null) return false;
  return scope === "all" || relation[scope] === true;
}

/** 拒绝时一律按“不存在”处理，不透露数据是否存在；真实原因只进日志（handoff 12.3）。 */
export function deny(actor: Actor | null, ability: Ability): never {
  getLogger().warn(
    { alert: "access_denied", ability, userId: actor?.userId ?? null, role: actor?.role ?? "guest" },
    "无权限的操作被拒绝",
  );
  throw new AppError("not_found", messages.targetNotFound);
}

/** 不允许时抛出错误。服务端操作和写入函数开头必须调用。 */
export function authorize(
  actor: Actor | null,
  ability: Ability,
  relation?: Relation,
): asserts actor is Actor {
  if (!can(actor, ability, relation)) deny(actor, ability);
}
