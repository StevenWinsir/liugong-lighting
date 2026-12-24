import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { auditLogs, customerProfiles, users } from "@/db/schema";
import {
  confirmEmailChange,
  createMember,
  disableMember,
  getActor,
  getCustomerProfile,
  listMembers,
  requestEmailChange,
  resendPasswordLink,
  resetMemberTwoFactor,
  restoreMember,
  updateCustomerProfile,
} from "@/modules/identity";
import { closeDb, getDb } from "@/server/db";
import { getLogger } from "@/server/logger";
import { createStudio, resetDatabase, signInAs } from "../support/factory";
import { codeFor, expectAppError, mailServer, startMail, wrongCode } from "../support/integration";

const ip = "203.0.113.10";
const profile = {
  contactName: "张三",
  company: "某某置业",
  contactPhone: "13800138000",
  customerType: null,
  city: "深圳",
};
let studio: Awaited<ReturnType<typeof createStudio>>;

beforeAll(startMail);
beforeEach(async () => {
  mailServer.received.length = 0;
  await resetDatabase();
  studio = await createStudio();
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await mailServer.stop();
  await closeDb();
});

/** 越权测试（关键路径 E7）。以后每增加一种数据，就在这里补一组。 */
describe("越权访问", () => {
  it("客户甲看不到也改不了客户乙的档案", async () => {
    const { customerA, customerB } = studio;
    const target = customerB.actor.userId;
    await expectAppError(getCustomerProfile(customerA.actor, target), "not_found");
    await expectAppError(updateCustomerProfile(customerA.actor, target, profile, ip), "not_found");
    expect((await getCustomerProfile(customerB.actor, target)).company).toBe("客户乙单位");
    expect((await getCustomerProfile(customerA.actor, customerA.actor.userId)).company).toBe(
      "客户甲单位",
    );
  });

  it("设计师不能查看客户档案，管理员可以", async () => {
    const target = studio.customerA.actor.userId;
    await expectAppError(getCustomerProfile(studio.designerA.actor, target), "not_found");
    expect((await getCustomerProfile(studio.admin.actor, target)).company).toBe("客户甲单位");
  });

  it("返回给客户的档案不含内部备注", async () => {
    const { actor } = studio.customerA;
    await getDb()
      .update(customerProfiles)
      .set({ internalNote: "压价严重" })
      .where(eq(customerProfiles.userId, actor.userId));
    expect(JSON.stringify(await getCustomerProfile(actor, actor.userId))).not.toContain("压价");
  });

  // R3-T8：绕过页面直接调用管理员操作
  it.each(["customerA", "designerA"] as const)(
    "R3-T8 %s 直接调用成员管理操作全部被拒绝并记入日志",
    async (who) => {
      const { actor } = studio[who];
      const target = studio.designerB.actor.userId;
      const member = { name: "王工", email: "wang@example.com", role: "admin" as const };
      const calls = [
        () => listMembers(actor),
        () => createMember(actor, member, ip),
        () => disableMember(actor, target, ip),
        () => restoreMember(actor, target, ip),
        () => resendPasswordLink(actor, target, ip),
        () => resetMemberTwoFactor(actor, target, ip),
      ];
      const before = await getDb().select().from(users);
      const warn = vi.spyOn(getLogger(), "warn");
      for (const call of calls) await expectAppError(call(), "not_found");
      expect(warn).toHaveBeenCalledTimes(calls.length);
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ alert: "access_denied", userId: actor.userId }),
        expect.any(String),
      );
      expect(await getDb().select().from(users)).toEqual(before);
      expect(mailServer.received).toEqual([]);
    },
  );
});

describe("客户账户", () => {
  it("修改资料，审计摘要里的手机号已遮盖", async () => {
    const { actor } = studio.customerA;
    await updateCustomerProfile(actor, actor.userId, profile, ip);
    expect(await getCustomerProfile(actor, actor.userId)).toEqual(profile);
    const [log] = await getDb().select().from(auditLogs);
    expect(log).toMatchObject({ action: "customer.profile_updated", actorId: actor.userId, ip });
    expect(JSON.stringify(log)).toContain("138****8000");
    expect(JSON.stringify(log)).not.toContain("13800138000");
  });

  it("更换邮箱：验证新邮箱，通知旧邮箱，退出其他设备，保留当前登录", async () => {
    const { actor, headers } = studio.customerA;
    const other = await signInAs(actor.userId);
    const email = "new@example.com";
    await requestEmailChange(actor, email, ip);
    const code = codeFor(email);
    await expectAppError(
      confirmEmailChange(actor, { email, code: wrongCode(code) }, headers, ip),
      "invalid_input",
    );
    await confirmEmailChange(actor, { email, code }, headers, ip);
    expect(await getActor(headers)).toMatchObject({ userId: actor.userId, email });
    expect(await getActor(other.headers)).toBeNull();
    expect(mailServer.latest(actor.email)?.subject).toContain("登录邮箱已更换");
    const [log] = await getDb().select().from(auditLogs);
    expect(log).toMatchObject({ action: "customer.email_changed" });
    expect(JSON.stringify(log)).not.toContain(email);
  });

  it("新邮箱已有账号时，页面结果相同，但不发验证码", async () => {
    const { customerA, customerB } = studio;
    const email = customerB.actor.email;
    await expect(requestEmailChange(customerA.actor, email, ip)).resolves.toBeUndefined();
    expect(() => codeFor(email)).toThrow();
    await expectAppError(
      confirmEmailChange(customerA.actor, { email, code: "123456" }, customerA.headers, ip),
      "invalid_input",
    );
  });

  it("别人的更换验证码不能用在自己的账号上", async () => {
    const { customerA, customerB } = studio;
    const email = "new@example.com";
    await requestEmailChange(customerA.actor, email, ip);
    await expectAppError(
      confirmEmailChange(customerB.actor, { email, code: codeFor(email) }, customerB.headers, ip),
      "invalid_input",
    );
  });

  it("员工不能走客户的更换邮箱流程", async () => {
    await expectAppError(
      requestEmailChange(studio.designerA.actor, "new@example.com", ip),
      "not_found",
    );
  });
});
