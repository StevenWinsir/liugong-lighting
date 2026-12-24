import { createOTP } from "@better-auth/utils/otp";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { auditLogs, sessions, twoFactors, users } from "@/db/schema";
import {
  confirmTwoFactorSetup,
  createMember,
  disableMember,
  getActor,
  listMembers,
  needsTwoFactorSetup,
  provisionAdmin,
  resendPasswordLink,
  resetMemberTwoFactor,
  restoreMember,
  setStaffPassword,
  signInStaff,
  startTwoFactorSetup,
  verifySecondFactor,
} from "@/modules/identity";
import { closeDb, getDb } from "@/server/db";
import {
  createStudio,
  createUser,
  resetDatabase,
  signInAs,
  toRequestHeaders,
} from "../support/factory";
import { TEST_PASSWORD as password } from "../support/credentials";
import { expectAppError, mailServer, startMail, tokenFor } from "../support/integration";

const ip = "203.0.113.10";
const guest = toRequestHeaders([]);
const email = "wang@example.com";
const newPassword = "another long password";

const secretOf = (totpUri: string) => new URL(totpUri).searchParams.get("secret")!;
/** 由二维码里的密钥算出当前动态验证码，相当于手机上的验证器 */
async function totp(totpUri: string): Promise<string> {
  const { base32 } = await import("@better-auth/utils/base32");
  const secret = new TextDecoder().decode(base32.decode(secretOf(totpUri)));
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}

const actions = async () =>
  (await getDb().select().from(auditLogs).orderBy(auditLogs.createdAt)).map((row) => row.action);

async function enableTwoFactor(userEmail = email) {
  const { setCookies } = await signInStaff({ email: userEmail, password }, guest, ip);
  const headers = toRequestHeaders(setCookies);
  const actor = (await getActor(headers))!;
  const setup = await startTwoFactorSetup(actor, password, headers);
  await confirmTwoFactorSetup(actor, await totp(setup.totpUri), headers, ip);
  return { ...setup, headers };
}

beforeAll(startMail);
beforeEach(async () => {
  mailServer.received.length = 0;
  mailServer.rejecting = false;
  await resetDatabase();
});
afterAll(async () => {
  await mailServer.stop();
  await closeDb();
});

describe("员工密码登录", () => {
  it("设计师登录成功，写入审计日志", async () => {
    await createUser({ email, role: "designer" });
    const { step, setCookies } = await signInStaff({ email, password }, guest, ip);
    expect(step).toBe("done");
    expect(await getActor(toRequestHeaders(setCookies))).toMatchObject({ email, role: "designer" });
    expect(await getDb().select().from(auditLogs)).toMatchObject([
      { action: "staff.signed_in", ip },
    ]);
  });

  it("密码错误、账号不存在、客户邮箱、已停用，提示完全相同", async () => {
    await createUser({ email, role: "designer" });
    await createUser({ email: "customer@example.com", role: "customer" });
    const disabled = await createUser({ email: "left@example.com", role: "designer" });
    await getDb().update(users).set({ disabledAt: new Date() }).where(eq(users.id, disabled.id));
    const attempts = [
      { email, password: "wrong password!" },
      { email: "nobody@example.com", password },
      { email: "customer@example.com", password },
      { email: "left@example.com", password },
    ];
    for (const attempt of attempts) {
      await expect(signInStaff(attempt, guest, ip)).rejects.toMatchObject({
        kind: "invalid_input",
        message: "邮箱或密码不正确。",
      });
    }
    expect(await getDb().select().from(sessions)).toEqual([]);
  });

  it("连续失败 5 次锁定 15 分钟，期间正确密码也不行，到期后恢复", async () => {
    await createUser({ email, role: "designer" });
    const wrong = { email, password: "wrong password!" };
    for (let i = 0; i < 5; i++) await expectAppError(signInStaff(wrong, guest, ip), "invalid_input");
    await expectAppError(signInStaff({ email, password }, guest, ip), "rate_limited", "15 分钟");
    await getDb().execute(sql`update rate_limits set expires_at = now() - interval '1 second'`);
    expect((await signInStaff({ email, password }, guest, ip)).step).toBe("done");
  });

  it("登录成功后失败次数清零", async () => {
    await createUser({ email, role: "designer" });
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 4; i++) {
        await expectAppError(signInStaff({ email, password: "x" }, guest, ip), "invalid_input");
      }
      await signInStaff({ email, password }, guest, ip);
    }
  });
});

describe("两步验证", () => {
  it("R3-T5 管理员未开启时须先设置，完成后才有管理权限", async () => {
    await createUser({ email, role: "admin" });
    const { step, setCookies } = await signInStaff({ email, password }, guest, ip);
    expect(step).toBe("setup");
    const headers = toRequestHeaders(setCookies);
    const before = (await getActor(headers))!;
    expect(needsTwoFactorSetup(before)).toBe(true);
    await expectAppError(listMembers(before), "not_found");

    await expectAppError(startTwoFactorSetup(before, "wrong", headers), "invalid_input", "密码");
    const { totpUri, backupCodes } = await startTwoFactorSetup(before, password, headers);
    expect(backupCodes).toHaveLength(10);
    await expectAppError(confirmTwoFactorSetup(before, "000000", headers, ip), "invalid_input");
    // 只扫码、未确认时仍然不算开启
    expect(needsTwoFactorSetup((await getActor(headers))!)).toBe(true);

    const cookies = await confirmTwoFactorSetup(before, await totp(totpUri), headers, ip);
    const after = (await getActor(toRequestHeaders(cookies))) ?? (await getActor(headers));
    expect(needsTwoFactorSetup(after!)).toBe(false);
    expect(await listMembers(after!)).toHaveLength(1);
  });

  it("开启后，只有密码得不到会话；动态验证码正确才能登录", async () => {
    await createUser({ email, role: "admin" });
    const { totpUri } = await enableTwoFactor();
    await getDb().delete(sessions);

    const { step, setCookies } = await signInStaff({ email, password }, guest, ip);
    expect(step).toBe("two_factor");
    const pending = toRequestHeaders(setCookies);
    expect(await getActor(pending)).toBeNull();
    expect(await getDb().select().from(sessions)).toEqual([]);

    await expectAppError(
      verifySecondFactor({ method: "totp", code: "000000" }, pending, ip),
      "invalid_input",
      "验证码不正确",
    );
    const cookies = await verifySecondFactor({ method: "totp", code: await totp(totpUri) }, pending, ip);
    expect(await getActor(toRequestHeaders(cookies))).toMatchObject({ role: "admin" });
    const [session] = await getDb().select().from(sessions);
    expect(session!.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(12 * 3_600_000);
  });

  it("备用码可以登录，每个只能用一次", async () => {
    await createUser({ email, role: "admin" });
    const { backupCodes } = await enableTwoFactor();
    const input = { method: "backup_code" as const, code: backupCodes[0]! };
    const start = async () =>
      toRequestHeaders((await signInStaff({ email, password }, guest, ip)).setCookies);
    expect(await verifySecondFactor(input, await start(), ip)).not.toEqual([]);
    await expectAppError(verifySecondFactor(input, await start(), ip), "invalid_input", "备用码");
  });

  it("动态验证码连续输错 5 次后锁定", async () => {
    await createUser({ email, role: "admin" });
    const { totpUri } = await enableTwoFactor();
    const { setCookies } = await signInStaff({ email, password }, guest, ip);
    const pending = toRequestHeaders(setCookies);
    for (let i = 0; i < 5; i++) {
      await expectAppError(
        verifySecondFactor({ method: "totp", code: "000000" }, pending, ip),
        "invalid_input",
      );
    }
    const code = await totp(totpUri);
    await expectAppError(verifySecondFactor({ method: "totp", code }, pending, ip), "invalid_input");
    expect(await getDb().select().from(twoFactors)).toMatchObject([{ failedVerificationCount: 5 }]);
  });

  it("密钥和备用码不以明文保存", async () => {
    await createUser({ email, role: "admin" });
    const { totpUri, backupCodes } = await enableTwoFactor();
    const stored = JSON.stringify(await getDb().select().from(twoFactors));
    expect(stored).not.toContain(secretOf(totpUri));
    expect(stored).not.toContain(backupCodes[0]);
  });
});

describe("成员管理", () => {
  it("新增设计师：收到链接，设置密码后登录；链接只能用一次", async () => {
    const { admin } = await createStudio();
    const member = { name: "王工", email, role: "designer" as const };
    expect(await createMember(admin.actor, member, ip)).toEqual({ mailSent: true });
    const input = { token: tokenFor(email), password: newPassword, confirmation: newPassword };
    await setStaffPassword(input, ip);
    expect((await signInStaff({ email, password: newPassword }, guest, ip)).step).toBe("done");
    await expectAppError(setStaffPassword(input, ip), "invalid_input", "链接已失效");
    expect(await actions()).toEqual(["member.created", "staff.password_set", "staff.signed_in"]);
  });

  it("重发链接后旧链接作废；链接过期后不能使用；设置新密码后其他登录全部退出", async () => {
    const { admin, designerA } = await createStudio();
    const { userId, email: address } = designerA.actor;
    const set = (token: string) =>
      setStaffPassword({ token, password: newPassword, confirmation: newPassword }, ip);
    await resendPasswordLink(admin.actor, userId, ip);
    const old = tokenFor(address);
    await resendPasswordLink(admin.actor, userId, ip);
    await expectAppError(set(old), "invalid_input");
    await getDb().execute(sql`update verifications set expires_at = now() - interval '1 second'`);
    await expectAppError(set(tokenFor(address)), "invalid_input");

    await resendPasswordLink(admin.actor, userId, ip);
    await set(tokenFor(address));
    expect(await getActor(designerA.headers)).toBeNull();
  });

  it("邮件没发出去时账号仍保留，可以重发", async () => {
    const { admin } = await createStudio();
    mailServer.rejecting = true;
    const member = { name: "王工", email, role: "designer" as const };
    expect(await createMember(admin.actor, member, ip)).toEqual({ mailSent: false });
    expect((await listMembers(admin.actor)).map((item) => item.email)).toContain(email);
  });

  it("已有账号的邮箱不能重复添加，包括客户邮箱", async () => {
    const { admin, customerA } = await createStudio();
    const member = { name: "王工", email: customerA.actor.email, role: "admin" as const };
    await expectAppError(createMember(admin.actor, member, ip), "conflict");
    expect((await getActor(customerA.headers))?.role).toBe("customer");
    expect(await actions()).toEqual([]);
  });

  it("R3-T6 停用在线设计师后，其会话立即失效且不能再登录；恢复后可以登录", async () => {
    const { admin, designerA } = await createStudio();
    const { userId, email: address } = designerA.actor;
    expect(await getActor(designerA.headers)).not.toBeNull();
    await disableMember(admin.actor, userId, ip);
    expect(await getActor(designerA.headers)).toBeNull();
    await expectAppError(signInStaff({ email: address, password }, guest, ip), "invalid_input");
    await restoreMember(admin.actor, userId, ip);
    expect((await signInStaff({ email: address, password }, guest, ip)).step).toBe("done");
    expect(await actions()).toEqual(["member.disabled", "member.restored", "staff.signed_in"]);
  });

  it("不能停用自己，也不能借成员管理操作客户账号", async () => {
    const { admin, customerA } = await createStudio();
    await expectAppError(disableMember(admin.actor, admin.actor.userId, ip), "conflict");
    await expectAppError(disableMember(admin.actor, customerA.actor.userId, ip), "not_found");
    expect(await getActor(customerA.headers)).not.toBeNull();
  });

  it("重置两步验证后，对方退出登录，管理员须重新开启", async () => {
    const { admin } = await createStudio();
    const other = await createUser({ email, role: "admin" });
    const { headers } = await enableTwoFactor();
    await resetMemberTwoFactor(admin.actor, other.id, ip);
    expect(await getActor(headers)).toBeNull();
    expect((await signInStaff({ email, password }, guest, ip)).step).toBe("setup");
    await expectAppError(resetMemberTwoFactor(admin.actor, admin.actor.userId, ip), "conflict");
  });
});

describe("首个管理员脚本", () => {
  it("创建管理员并给出可用链接；重复执行只重发链接；拒绝占用其他账号", async () => {
    const first = await provisionAdmin({ name: "负责人", email });
    expect(first.created).toBe(true);
    expect((await provisionAdmin({ name: "负责人", email })).created).toBe(false);
    const { url } = await provisionAdmin({ name: "负责人", email });
    const token = new URL(url).hash.replace("#token=", "");
    await setStaffPassword({ token, password: newPassword, confirmation: newPassword }, ip);
    expect((await signInStaff({ email, password: newPassword }, guest, ip)).step).toBe("setup");

    await createUser({ email: "c@example.com", role: "customer" });
    await expectAppError(provisionAdmin({ name: "", email: "c@example.com" }), "conflict");
  });

  it("可以为丢失手机的唯一管理员重置两步验证", async () => {
    await createUser({ email, role: "admin" });
    await enableTwoFactor();
    await provisionAdmin({ name: "", email }, { resetTwoFactor: true });
    expect((await signInStaff({ email, password }, guest, ip)).step).toBe("setup");
  });
});

it("停用时间写入后，即使会话记录还在，也不再认可", async () => {
  const user = await createUser({ email, role: "designer" });
  const { headers } = await signInAs(user.id);
  await getDb().update(users).set({ disabledAt: new Date() }).where(eq(users.id, user.id));
  expect(await getActor(headers)).toBeNull();
});
