import { hashPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import type { Role } from "@/config/routes";
import { accounts, customerProfiles, notificationDeliveries, users } from "@/db/schema";
import { getActor, type Actor } from "@/modules/identity";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { enqueue } from "@/server/jobs";
import { TEST_PASSWORD } from "./credentials";

/** 清空全部业务数据。只会在名称以 _test 结尾的库中执行，见 integration-setup。 */
export async function resetDatabase(): Promise<void> {
  // 用户表级联清空文件、通知等引用它的表，作品表级联清空素材。审计日志和状态历史禁止改删，触发器只拦截逐行操作，测试库可以整表清空
  await getDb().execute(
    sql`truncate table users, works, verifications, rate_limits, document_counters, audit_logs, status_history cascade`,
  );
  await getDb().execute(sql`delete from pgboss.job`);
}

let passwordHash: Promise<string> | undefined;

type NewUser = { email: string; role: Role; name?: string; twoFactorEnabled?: boolean };

/** 写入一个用户。员工带密码，客户带档案。 */
export async function createUser({ email, role, name = "", twoFactorEnabled = false }: NewUser) {
  const db = getDb();
  const [user] = await db
    .insert(users)
    .values({ email, role, name, twoFactorEnabled, emailVerified: true })
    .returning();
  if (role === "customer") {
    await db.insert(customerProfiles).values({ userId: user!.id, company: `${name}单位` });
  } else {
    passwordHash ??= hashPassword(TEST_PASSWORD);
    await db.insert(accounts).values({
      userId: user!.id,
      accountId: user!.id,
      providerId: "credential",
      password: await passwordHash,
    });
  }
  return user!;
}

/** 把响应里的 Cookie 变成下一次请求的请求头。 */
export function toRequestHeaders(setCookies: readonly string[], ip = "203.0.113.10"): Headers {
  const cookies = setCookies
    .filter((cookie) => !/max-age=0/i.test(cookie))
    .map((cookie) => cookie.split(";")[0]);
  return new Headers({ cookie: cookies.join("; "), "x-real-ip": ip });
}

/** 直接为用户建立一个会话，返回带 Cookie 的请求头和当前用户。 */
export async function signInAs(userId: string): Promise<{ headers: Headers; actor: Actor }> {
  const context = await getAuth().$context;
  const session = await context.internalAdapter.createSession(userId);
  const signature = await sign(session.token, context.secret);
  const headers = toRequestHeaders([
    `${context.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${signature}`)}`,
  ]);
  const actor = await getActor(headers);
  if (!actor) throw new Error("测试会话建立失败");
  return { headers, actor };
}

async function sign(value: string, secret: string): Promise<string> {
  const bytes = new TextEncoder();
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", bytes.encode(secret), algorithm, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, bytes.encode(value))).toString("base64");
}

/** 标准测试数据：两个客户、两个设计师、一个管理员（R3-12）。以后每加一种数据就用它测越权。 */
export async function createStudio() {
  const signIn = async (user: NewUser) => signInAs((await createUser(user)).id);
  return {
    customerA: await signIn({ email: "customer-a@example.com", role: "customer", name: "客户甲" }),
    customerB: await signIn({ email: "customer-b@example.com", role: "customer", name: "客户乙" }),
    designerA: await signIn({ email: "designer-a@example.com", role: "designer", name: "设计师甲" }),
    designerB: await signIn({ email: "designer-b@example.com", role: "designer", name: "设计师乙" }),
    admin: await signIn({
      email: "admin@example.com",
      role: "admin",
      name: "负责人",
      twoFactorEnabled: true,
    }),
  };
}

/** 一封重试用完仍没有送达的邮件，以及对应的失败任务。真实等待要几十分钟，直接写成结果。 */
export async function createFailedDelivery(recipient: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [delivery] = await tx
      .insert(notificationDeliveries)
      .values({
        channel: "email",
        recipient,
        template: "quoteReceived",
        params: { number: "BJ20270101-009", summary: "测试" },
        idempotencyKey: `failed:${recipient}`,
        status: "failed",
        attempts: 6,
        errorReason: "收件服务器拒收",
      })
      .returning();
    const jobId = await enqueue(
      tx,
      "notificationDeliver",
      { deliveryId: delivery!.id },
      { startAfter: new Date(Date.now() + 3_600_000) },
    );
    await tx.execute(sql`
      update pgboss.job set state = 'failed', retry_count = 5, completed_on = now(),
        output = '{"message": "收件服务器拒收"}' where id = ${jobId}`);
  });
}
