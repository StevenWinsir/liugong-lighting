import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { customerProfiles, rateLimits, sessions, users } from "@/db/schema";
import { getActor, requestLoginCode, signInWithCode, signOut } from "@/modules/identity";
import { closeDb, getDb } from "@/server/db";
import { createUser, resetDatabase, signInAs, toRequestHeaders } from "../support/factory";
import { codeFor, expectAppError, mailServer, startMail, wrongCode } from "../support/integration";

const email = "zhang.san@example.com";
const ip = "203.0.113.10";
const headers = toRequestHeaders([]);
const allUsers = () => getDb().select().from(users);
/** 让 60 秒限制到期，不影响其他限制 */
const passResendWait = () =>
  getDb()
    .update(rateLimits)
    .set({ expiresAt: sql`now() - interval '1 second'` })
    .where(sql`${rateLimits.expiresAt} < now() + interval '2 minutes'`);
const login = async (address = email) => {
  await requestLoginCode(address, ip);
  return signInWithCode({ email: address, code: codeFor(address) }, headers);
};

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

describe("客户邮箱验证码登录", () => {
  it("R3-T1 新邮箱自动注册，邮箱标记为已验证，并建立客户档案", async () => {
    const actor = await getActor(toRequestHeaders(await login()));
    expect(actor).toMatchObject({ email, role: "customer" });
    const [user] = await allUsers();
    expect(user).toMatchObject({ email, emailVerified: true, role: "customer", loginPhone: null });
    const profiles = await getDb().select().from(customerProfiles);
    expect(profiles).toMatchObject([{ userId: user!.id, source: "website" }]);
  });

  it("登录 Cookie 只允许服务端读取，并限制跨站携带", async () => {
    const [cookie] = await login();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("R3-T2 连续输错 3 次后，正确的验证码也不能用，重新获取后可以登录", async () => {
    await requestLoginCode(email, ip);
    const code = codeFor(email);
    const wrong = { email, code: wrongCode(code) };
    for (let i = 0; i < 3; i++) {
      await expectAppError(signInWithCode(wrong, headers), "invalid_input", "不正确");
    }
    await expectAppError(signInWithCode({ email, code }, headers), "invalid_input", "重新获取");
    expect(await allUsers()).toEqual([]);
    await passResendWait();
    expect(await login()).not.toEqual([]);
  });

  it("重新获取后旧验证码失效；用过的验证码不能再用", async () => {
    await requestLoginCode(email, ip);
    const old = codeFor(email);
    await passResendWait();
    await requestLoginCode(email, ip);
    const code = codeFor(email);
    if (old !== code) {
      await expectAppError(signInWithCode({ email, code: old }, headers), "invalid_input");
    }
    await signInWithCode({ email, code }, headers);
    await expectAppError(signInWithCode({ email, code }, headers), "invalid_input");
  });

  it("验证码超过 10 分钟后不能使用", async () => {
    await requestLoginCode(email, ip);
    await getDb().execute(sql`update verifications set expires_at = expires_at - interval '10 minutes'`);
    await expectAppError(
      signInWithCode({ email, code: codeFor(email) }, headers),
      "invalid_input",
      "过期",
    );
  });

  it("数据库里不保存验证码和邮箱明文", async () => {
    await requestLoginCode(email, ip);
    const { rows } = await getDb().execute(sql`select identifier, value from verifications`);
    expect(JSON.stringify(rows)).not.toContain(codeFor(email));
    expect(JSON.stringify(rows)).not.toContain(email);
  });

  it("R3-T15 大小写不同的同一邮箱进入同一个账号", async () => {
    const first = await getActor(toRequestHeaders(await login()));
    await passResendWait();
    const { requestCodeSchema } = await import("@/modules/identity");
    const second = await login(requestCodeSchema.parse({ email: " Zhang.San@EXAMPLE.com " }).email);
    expect((await getActor(toRequestHeaders(second)))?.userId).toBe(first?.userId);
    expect(await allUsers()).toHaveLength(1);
    // 即使绕过程序写入，数据库也拒绝大写邮箱
    await expect(getDb().insert(users).values({ email: "A@example.com" })).rejects.toMatchObject({
      cause: { constraint: "users_email_lowercase" },
    });
  });

  it.each(["designer", "admin"] as const)(
    "R3-T16 %s 的邮箱从客户入口拿不到验证码，表面结果与普通邮箱相同",
    async (role) => {
      await createUser({ email, role });
      await expect(requestLoginCode(email, ip)).resolves.toBeUndefined();
      expect(mailServer.latest(email)?.text).toContain("员工登录页");
      expect(() => codeFor(email)).toThrow();
      for (const code of ["000000", "123456"]) {
        await expectAppError(signInWithCode({ email, code }, headers), "invalid_input", "不正确");
      }
      expect(await getDb().select().from(sessions)).toEqual([]);
    },
  );

  it("获取验证码后才被改为员工的账号，也不能用该验证码登录", async () => {
    const user = await createUser({ email, role: "customer" });
    await requestLoginCode(email, ip);
    await getDb().update(users).set({ role: "designer" }).where(eq(users.id, user.id));
    await expectAppError(
      signInWithCode({ email, code: codeFor(email) }, headers),
      "invalid_input",
      "不正确",
    );
  });
});

describe("发送限制", () => {
  it("R3-T3 60 秒内重复获取被拒绝，并说明还要等多久", async () => {
    await requestLoginCode(email, ip);
    await expectAppError(requestLoginCode(email, ip), "rate_limited", "秒后再获取");
    expect(mailServer.received).toHaveLength(1);
  });

  it("R3-T3 同一邮箱每天最多 10 次；计数在数据库里，重建连接后仍有效", async () => {
    for (let i = 0; i < 10; i++) {
      await requestLoginCode(email, `203.0.113.${i}`);
      await passResendWait();
    }
    await closeDb();
    await expectAppError(requestLoginCode(email, "203.0.113.99"), "rate_limited", "今天");
    expect(mailServer.received).toHaveLength(10);
  });

  it("同一 IP 每小时最多 20 次，其他 IP 不受影响", async () => {
    for (let i = 0; i < 20; i++) await requestLoginCode(`user${i}@example.com`, ip);
    await expectAppError(requestLoginCode("user20@example.com", ip), "rate_limited", "当前网络");
    await expect(requestLoginCode("user20@example.com", "203.0.113.11")).resolves.toBeUndefined();
  });

  it("并发请求只有一个能通过 60 秒限制", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => requestLoginCode(email, ip)),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(mailServer.received).toHaveLength(1);
  });

  it("邮件没发出去时如实提示，且可以马上重试", async () => {
    mailServer.rejecting = true;
    await expectAppError(requestLoginCode(email, ip), "unavailable", "邮件暂时发不出去");
    mailServer.rejecting = false;
    await expect(requestLoginCode(email, ip)).resolves.toBeUndefined();
  });
});

describe("会话", () => {
  const DAY = 86_400_000;
  const remaining = async () => {
    const [session] = await getDb().select().from(sessions);
    return session!.expiresAt.getTime() - Date.now();
  };

  it("客户会话 30 天，活跃时顺延，过期后失效", async () => {
    const { headers: signedIn } = await signInAs((await createUser({ email, role: "customer" })).id);
    expect(await remaining()).toBeGreaterThan(29.9 * DAY);

    await getDb().update(sessions).set({ expiresAt: sql`now() + interval '10 days'` });
    expect(await getActor(signedIn)).not.toBeNull();
    expect(await remaining()).toBeGreaterThan(29.9 * DAY);

    await getDb().update(sessions).set({ expiresAt: sql`now() - interval '1 second'` });
    expect(await getActor(signedIn)).toBeNull();
  });

  it("员工会话 12 小时，使用时不顺延", async () => {
    const { headers: signedIn } = await signInAs((await createUser({ email, role: "designer" })).id);
    expect(await remaining()).toBeLessThanOrEqual(12 * 3_600_000);
    await getDb().update(sessions).set({ expiresAt: sql`now() + interval '1 hour'` });
    expect(await getActor(signedIn)).not.toBeNull();
    expect(await remaining()).toBeLessThanOrEqual(3_600_000);
  });

  it("退出后原来的 Cookie 立即失效", async () => {
    const { headers: signedIn } = await signInAs((await createUser({ email, role: "customer" })).id);
    expect((await signOut(signedIn)).join()).toMatch(/max-age=0/i);
    expect(await getActor(signedIn)).toBeNull();
    expect(await getDb().select().from(sessions)).toEqual([]);
  });

  it("伪造或改动过的 Cookie 无效", async () => {
    const { headers: signedIn } = await signInAs((await createUser({ email, role: "customer" })).id);
    const cookie = signedIn.get("cookie")!;
    const [name, value] = [cookie.slice(0, cookie.indexOf("=")), cookie.slice(cookie.indexOf("=") + 1)];
    const token = decodeURIComponent(value).split(".")[0];
    for (const forged of [token, `${token}.AAAA`, "x"]) {
      expect(await getActor(new Headers({ cookie: `${name}=${forged}` }))).toBeNull();
    }
  });
});
