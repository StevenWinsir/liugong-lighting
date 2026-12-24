import { afterEach, describe, expect, it, vi } from "vitest";
import { permissionMatrix, type Ability } from "@/config/permissions";
import { AppError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import {
  authorize,
  can,
  needsTwoFactorSetup,
  scopeOf,
  type Actor,
} from "@/modules/identity/permissions";

const actor = (role: Actor["role"], twoFactorEnabled = true): Actor => ({
  userId: `${role}-id`,
  sessionId: "session",
  email: `${role}@example.com`,
  name: "",
  role,
  twoFactorEnabled,
});

const subjects = {
  guest: null,
  customer: actor("customer", false),
  designer: actor("designer", false),
  admin: actor("admin"),
};
type Who = keyof typeof subjects;

/**
 * handoff 12.2 的权限矩阵，照文档另写一份，不从配置推导，改错任何一格都会失败。
 * 每格依次为：与自己无关的对象、自己名下的、自己参与的。1 允许，0 拒绝。
 */
const expected: Record<Ability, Record<Who, string>> = {
  "site.view": { guest: "111", customer: "111", designer: "111", admin: "111" },
  "inquiry.submit": { guest: "111", customer: "010", designer: "000", admin: "000" },
  "inquiry.createForCustomer": { guest: "000", customer: "000", designer: "000", admin: "111" },
  "inquiry.view": { guest: "000", customer: "010", designer: "111", admin: "111" },
  "contact.view": { guest: "000", customer: "010", designer: "001", admin: "111" },
  "inquiry.handle": { guest: "000", customer: "000", designer: "001", admin: "111" },
  "quote.view": { guest: "000", customer: "010", designer: "111", admin: "111" },
  "quote.draft": { guest: "000", customer: "000", designer: "111", admin: "111" },
  "quote.send": { guest: "000", customer: "000", designer: "000", admin: "111" },
  "quote.answer": { guest: "000", customer: "010", designer: "000", admin: "000" },
  "project.manage": { guest: "000", customer: "000", designer: "000", admin: "111" },
  "project.view": { guest: "000", customer: "010", designer: "001", admin: "111" },
  "deliverable.upload": { guest: "000", customer: "000", designer: "001", admin: "111" },
  "deliverable.approve": { guest: "000", customer: "010", designer: "000", admin: "000" },
  "source.release": { guest: "000", customer: "000", designer: "000", admin: "111" },
  "finance.view": { guest: "000", customer: "010", designer: "000", admin: "111" },
  "finance.manage": { guest: "000", customer: "000", designer: "000", admin: "111" },
  "content.manage": { guest: "000", customer: "000", designer: "000", admin: "111" },
  "member.manage": { guest: "000", customer: "000", designer: "000", admin: "111" },
  "audit.view": { guest: "000", customer: "000", designer: "000", admin: "111" },
  "profile.manage": { guest: "000", customer: "010", designer: "000", admin: "111" },
};

const relations = [{}, { own: true }, { assigned: true }];
const abilities = Object.keys(permissionMatrix) as Ability[];

describe("权限矩阵", () => {
  it("每项能力都有对照", () => {
    expect(Object.keys(expected).sort()).toEqual([...abilities].sort());
  });

  it.each(abilities.flatMap((ability) => (Object.keys(subjects) as Who[]).map((who) => ({ ability, who }))))(
    "$who：$ability",
    ({ ability, who }) => {
      const result = relations.map((relation) => (can(subjects[who], ability, relation) ? 1 : 0));
      expect(result.join("")).toBe(expected[ability][who]);
    },
  );
});

describe("未开启两步验证的管理员", () => {
  it("除浏览官网外全部拒绝", () => {
    const restricted = actor("admin", false);
    expect(needsTwoFactorSetup(restricted)).toBe(true);
    expect(abilities.filter((ability) => scopeOf(restricted, ability))).toEqual(["site.view"]);
  });

  it("设计师不强制开启", () => {
    expect(needsTwoFactorSetup(actor("designer", false))).toBe(false);
  });
});

describe("authorize", () => {
  afterEach(() => vi.restoreAllMocks());

  it("允许时不抛错", () => {
    expect(() => authorize(subjects.admin, "member.manage")).not.toThrow();
  });

  it.each(["guest", "designer"] as const)("拒绝 %s 时提示“不存在”并记日志", (who) => {
    vi.stubEnv("LOG_LEVEL", "fatal");
    const warn = vi.spyOn(getLogger(), "warn");
    let error: unknown;
    try {
      authorize(subjects[who], "member.manage");
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ kind: "not_found", status: 404 });
    expect((error as AppError).message).not.toMatch(/权限不足|管理员/);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ alert: "access_denied", ability: "member.manage", role: who }),
      expect.any(String),
    );
    vi.unstubAllEnvs();
  });
});
