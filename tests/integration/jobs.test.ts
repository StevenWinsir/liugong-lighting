import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { jobs, type JobName } from "@/config/jobs";
import {
  auditLogs,
  notificationDeliveries,
  notifications,
  rateLimits,
  sessions,
  verifications,
} from "@/db/schema";
import { purgeExpiredCredentials } from "@/modules/identity";
import {
  listInbox,
  listMailTroubles,
  listTroubledDeliveries,
  markRead,
  notify,
  resendDelivery,
  type NotifyInput,
} from "@/modules/notification";
import { getJobOverview, jobListSchema, retryJob } from "@/modules/operation";
import { closeDb, getDb } from "@/server/db";
import { closeBoss, enqueue, startWorker, type JobHandlers } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { purgeExpiredRateLimits } from "@/server/rate-limit";
import { handlers } from "@/worker/handlers";
import { testWebhookPort } from "../support/env";
import { createStudio, resetDatabase } from "../support/factory";
import { expectAppError, mailServer, startMail } from "../support/integration";
import { TestWebhook } from "../support/webhook";

const ip = "203.0.113.10";
const webhook = new TestWebhook();
let studio: Awaited<ReturnType<typeof createStudio>>;
let stopWorker: (() => Promise<void>) | undefined;

const run = async (overrides: Partial<JobHandlers> = {}) => {
  stopWorker = await startWorker({ ...handlers, ...overrides });
};

beforeAll(async () => {
  await startMail();
  await webhook.start(testWebhookPort);
});
beforeEach(async () => {
  mailServer.received.length = 0;
  mailServer.rejecting = false;
  webhook.received.length = 0;
  webhook.errcode = 0;
  await resetDatabase();
  studio = await createStudio();
});
afterEach(async () => {
  await stopWorker?.();
  stopWorker = undefined;
  vi.restoreAllMocks();
});
afterAll(async () => {
  await mailServer.stop();
  await webhook.stop();
  await closeBoss();
  await closeDb();
});

type JobRow = { id: string; name: string; state: string; retry_count: number; wait: number };
const jobRows = async (name: JobName) =>
  (
    await getDb().execute<JobRow>(
      sql`select id, name, state::text, retry_count, extract(epoch from start_after - now())::float as wait
          from pgboss.job where name = ${name} order by created_on`,
    )
  ).rows;

const until = (check: () => Promise<void> | void, timeout = 20_000) =>
  vi.waitFor(check, { timeout, interval: 100 });

const send = (input: NotifyInput) => getDb().transaction((tx) => notify(tx, input));
const quote = (userId: string, id = "BJ20270101-001"): NotifyInput => ({
  event: "quoteReceived",
  eventKey: `quote:${id}:sent`,
  params: { number: id, summary: "报价有效期 15 天。" },
  customer: { userId },
  href: { customer: "/portal/quotes" },
});

describe("任务框架", () => {
  it("事务回滚时任务不存在，提交后才执行", async () => {
    const fileProcess = vi.fn().mockResolvedValue(undefined);
    await run({ fileProcess });
    await expect(
      getDb().transaction(async (tx) => {
        await enqueue(tx, "fileProcess", { fileId: randomUUID() });
        throw new Error("业务失败");
      }),
    ).rejects.toThrow("业务失败");
    expect(await jobRows("fileProcess")).toEqual([]);
    const fileId = randomUUID();
    await getDb().transaction((tx) => enqueue(tx, "fileProcess", { fileId }));
    await until(() => expect(fileProcess).toHaveBeenCalledTimes(1));
    expect(fileProcess).toHaveBeenCalledWith({ fileId }, expect.objectContaining({ attempt: 1 }));
  });

  it("图片任务一次只处理 1 个", { timeout: 25_000 }, async () => {
    let running = 0;
    let peak = 0;
    let done = 0;
    const fileProcess = async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 200));
      running -= 1;
      done += 1;
    };
    await getDb().transaction(async (tx) => {
      for (let i = 0; i < 4; i += 1) await enqueue(tx, "fileProcess", { fileId: randomUUID() });
    });
    await run({ fileProcess });
    await until(() => expect(done).toBe(4));
    expect(peak).toBe(1);
  });

  it("定时计划按上海时间登记，取消的计划会被删掉", async () => {
    await getDb().execute(
      sql`insert into pgboss.schedule (name, key, cron, timezone) values ('fileCleanup', 'old', '0 1 * * *', 'UTC') on conflict do nothing`,
    );
    await run();
    const { rows } = await getDb().execute(
      sql`select name, key, cron, timezone from pgboss.schedule order by name, key`,
    );
    expect(rows).toEqual([
      { name: "dueReminder", key: "inquiries", cron: "0 9 * * *", timezone: "Asia/Shanghai" },
      { name: "dueReminder", key: "payments", cron: "0 9 * * *", timezone: "Asia/Shanghai" },
      { name: "dueReminder", key: "projects", cron: "0 9 * * *", timezone: "Asia/Shanghai" },
      { name: "dueReminder", key: "quotes", cron: "0 9 * * *", timezone: "Asia/Shanghai" },
      { name: "expiredDataCleanup", key: "all", cron: "0 4 * * *", timezone: "Asia/Shanghai" },
      { name: "fileCleanup", key: "expired", cron: "0 3 * * *", timezone: "Asia/Shanghai" },
      { name: "fileCleanup", key: "unfinished", cron: "0 * * * *", timezone: "Asia/Shanghai" },
      { name: "quoteExpire", key: "hourly", cron: "0 * * * *", timezone: "Asia/Shanghai" },
      { name: "worksRefresh", key: "daily", cron: "1 0 * * *", timezone: "Asia/Shanghai" },
    ]);
  });

  it("停止时等当前任务做完，不领取新任务", async () => {
    let finished = false;
    const started = Promise.withResolvers<void>();
    const fileProcess = vi.fn(async () => {
      started.resolve();
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      finished = true;
    });
    await run({ fileProcess });
    await getDb().transaction((tx) => enqueue(tx, "fileProcess", { fileId: randomUUID() }));
    await started.promise;
    const stopping = stopWorker!();
    stopWorker = undefined;
    // 信号发出的瞬间，正在进行的一次领取仍会照常完成；过了这一刻才写入新任务，此时旧任务还没做完
    await new Promise((resolve) => setTimeout(resolve, 500));
    await getDb().transaction((tx) => enqueue(tx, "fileProcess", { fileId: randomUUID() }));
    expect(finished).toBe(false);
    await stopping;
    expect(finished).toBe(true);
    expect((await jobRows("fileProcess")).map((job) => job.state)).toEqual(["completed", "created"]);
    expect(fileProcess).toHaveBeenCalledTimes(1);
  });

  it("失败原因进入任务表之前已经脱敏", async () => {
    await run({
      cacheRefresh: () => Promise.reject(new Error("连接 postgresql://app:s3cret@db 失败，用户 zhang@example.com")),
    });
    await getDb().transaction((tx) => enqueue(tx, "cacheRefresh", { tags: ["works"] }));
    await until(async () => expect((await jobRows("cacheRefresh"))[0]?.state).toBe("retry"));
    const { rows } = await getDb().execute(sql`select output::text from pgboss.job where name = 'cacheRefresh'`);
    expect(JSON.stringify(rows)).not.toMatch(/s3cret|zhang@/);
  });
});

describe("通知", () => {
  it("报价通知：站内和邮件各一份，重复调用不重复，业务回滚则都没有", async () => {
    await run();
    const { actor } = studio.customerA;
    await expect(
      getDb().transaction(async (tx) => {
        await notify(tx, quote(actor.userId, "BJ-回滚"));
        throw new Error("业务失败");
      }),
    ).rejects.toThrow();
    for (let i = 0; i < 3; i += 1) await send(quote(actor.userId));
    await until(() => expect(mailServer.latest(actor.email)).toBeDefined());
    await until(async () => expect((await jobRows("notificationDeliver"))[0]?.state).toBe("completed"));
    expect(mailServer.received).toHaveLength(1);
    const mail = mailServer.latest(actor.email)!;
    expect(mail.subject).toContain("新报价");
    expect(mail.text).toContain("BJ20270101-001");
    // 只有登录入口，没有下载地址
    expect(mail.text.match(/https?:\S+/g)).toEqual(["http://localhost:52888/login"]);
    expect(await getDb().select().from(notificationDeliveries)).toEqual([
      expect.objectContaining({
        channel: "email",
        status: "sent",
        attempts: 1,
        recipientId: actor.userId,
        receipt: expect.stringContaining("250"),
      }),
    ]);
    expect((await listInbox(actor, 1)).items).toEqual([
      expect.objectContaining({ title: "您有一份新报价 BJ20270101-001", read: false, href: "/portal/quotes" }),
    ]);
    // 任务里只有投递编号，没有邮箱和内容
    const { rows } = await getDb().execute<{ data: object }>(
      sql`select data from pgboss.job where name = 'notificationDeliver'`,
    );
    expect(rows.map((row) => Object.keys(row.data))).toEqual([["deliveryId"]]);
  });

  it("新询单：没有账号的客户收回执，管理员收站内通知，企业微信群收摘要", async () => {
    await run();
    await send({
      event: "inquirySubmitted",
      eventKey: "inquiry:1:submitted",
      params: { number: "XD20270101-001", summary: "酒店，深圳，灯光方案与效果图" },
      customer: { email: "Guest@Example.com" },
      href: { staff: "/admin/inquiries" },
    });
    await until(() => expect(webhook.received).toHaveLength(1));
    await until(() => expect(mailServer.latest("guest@example.com")?.text).toContain("XD20270101-001"));
    expect(webhook.received[0]).toBe("新询单 XD20270101-001\n酒店，深圳，灯光方案与效果图");
    expect((await listInbox(studio.admin.actor, 1)).unread).toBe(1);
    expect((await listInbox(studio.designerA.actor, 1)).unread).toBe(0);
  });

  it("留言邮件：同一项目一小时内最多一封，期间的留言合并计数", async () => {
    await run();
    const { actor } = studio.customerA;
    const message = (id: number, project = "p1"): NotifyInput => ({
      event: "projectMessage",
      eventKey: `message:${project}:${id}`,
      params: { number: "XM20270101-001", summary: `第 ${id} 条` },
      customer: { userId: actor.userId },
      only: "customer",
      mergeKey: `project:${project}`,
    });
    await send(message(1));
    await until(() => expect(mailServer.received).toHaveLength(1));
    await until(async () =>
      expect((await getDb().select().from(notificationDeliveries))[0]?.status).toBe("sent"),
    );
    for (const id of [2, 3, 3, 4]) await send(message(id));
    await send(message(5, "p2"));
    await until(() => expect(mailServer.received).toHaveLength(2));
    const merged = await getDb()
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.status, "pending"));
    expect(merged).toEqual([
      expect.objectContaining({ params: expect.objectContaining({ count: 3, summary: "第 4 条" }) }),
    ]);
    const [waiting] = (await jobRows("notificationDeliver")).filter((job) => job.state === "created");
    expect(waiting!.wait).toBeGreaterThan(58 * 60);
    expect(waiting!.wait).toBeLessThanOrEqual(60 * 60);
    // 到时间后发出一封，写明条数
    await getDb().execute(sql`update pgboss.job set start_after = now() where id = ${waiting!.id}`);
    await until(() => expect(mailServer.latest(actor.email)?.text).toContain("3 条新留言"));
    // 站内通知不合并，每条都有
    expect((await listInbox(actor, 1)).unread).toBe(5);
  }, 30_000);

  // R4-T10
  it("R4-T10 邮件持续失败：重试 5 次、间隔递增，进入失败队列并告警，其他渠道不受影响，可手动重试", async () => {
    mailServer.rejecting = true;
    const error = vi.spyOn(getLogger(), "error");
    await run();
    const { actor } = studio.customerA;
    await send({
      event: "inquirySubmitted",
      eventKey: "inquiry:2:submitted",
      params: { number: "XD20270101-002", summary: "桥梁，成都" },
      customer: { userId: actor.userId },
    });
    // 群消息立即送达，不等邮件
    await until(() => expect(webhook.received).toEqual(["新询单 XD20270101-002\n桥梁，成都"]));
    const mailJob = async () =>
      (await jobRows("notificationDeliver")).find((job) => job.state !== "completed")!;

    const waits: number[] = [];
    for (let attempt = 1; attempt <= jobs.notificationDeliver.retries; attempt += 1) {
      await until(async () => {
        const job = await mailJob();
        expect(job.state).toBe("retry");
        expect(job.retry_count).toBe(attempt - 1);
        expect(job.wait).toBeGreaterThan(5);
      });
      const job = await mailJob();
      waits.push(Math.round(job.wait));
      // 不真的等几十分钟：核对计划时间后提前执行
      await getDb().execute(sql`update pgboss.job set start_after = now() where id = ${job.id}`);
    }
    await until(async () => expect((await mailJob()).state).toBe("failed"));
    expect(waits.every((wait, i) => i === 0 || wait > waits[i - 1]! * 0.99)).toBe(true);
    expect(waits.at(-1)!).toBeGreaterThan(waits[0]! * 4);
    console.log(`R4-T10 各次重试前的等待秒数：${waits.join("、")}`);

    await until(() => expect(webhook.received).toHaveLength(2));
    expect(webhook.received[1]).toContain("【系统异常】通知投递失败");
    expect(webhook.received[1]).toContain("已重试 5 次");
    expect(webhook.received[1]).not.toContain(actor.email);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ alert: "job_failed", job: "notificationDeliver" }),
      expect.any(String),
    );
    const { items } = await listTroubledDeliveries(studio.admin.actor, 1);
    expect(items).toEqual([
      expect.objectContaining({ channel: "email", status: "failed", attempts: 6, title: "新询单 XD20270101-002" }),
    ]);

    // 后台能看到并手动重试，邮件恢复后送达
    const failed = await getJobOverview(studio.admin.actor, jobListSchema.parse({}));
    expect(failed.counts.failed).toBe(1);
    expect(failed.items[0]).toMatchObject({ name: "notificationDeliver", attempts: 6 });
    mailServer.rejecting = false;
    await retryJob(studio.admin.actor, failed.items[0]!.id, ip);
    await until(() => expect(mailServer.latest(actor.email)?.text).toContain("XD20270101-002"));
    expect((await getDb().select().from(auditLogs)).map((log) => log.action)).toContain("job.retried");
    await until(async () =>
      expect((await getJobOverview(studio.admin.actor, jobListSchema.parse({}))).counts.failed).toBe(0),
    );
  }, 60_000);

  it("运维群消息本身失败时只记日志，不会循环告警", async () => {
    webhook.errcode = 45009;
    await send({
      event: "systemFailure",
      eventKey: "test:1",
      params: { number: "测试", summary: "测试" },
    });
    await getDb().execute(sql`update pgboss.job set retry_limit = 0`);
    await run();
    await until(async () => expect((await jobRows("jobFailure"))[0]?.state).toBe("completed"));
    const deliveries = await getDb().select().from(notificationDeliveries);
    expect(deliveries).toEqual([
      expect.objectContaining({ channel: "wecomOps", status: "failed", errorReason: expect.stringContaining("45009") }),
    ]);
  });

  it("发送途中被中断：标记结果不明并告警，不自动重发；管理员核对后可以重发", async () => {
    const { actor } = studio.customerA;
    await send(quote(actor.userId));
    // 模拟：邮件已经交给邮件服务，还没来得及记录就被强制结束，任务随后重做
    await getDb().update(notificationDeliveries).set({ status: "sending", attempts: 1 });
    await run();
    await until(() => expect(webhook.received[0]).toContain("通知发送结果不明"));
    expect(mailServer.received).toEqual([]);
    const { items } = await listTroubledDeliveries(studio.admin.actor, 1);
    expect(items).toEqual([expect.objectContaining({ channel: "email", status: "uncertain" })]);
    await expectAppError(resendDelivery(actor, items[0]!.id, ip), "not_found");
    await resendDelivery(studio.admin.actor, items[0]!.id, ip);
    await until(() => expect(mailServer.received).toHaveLength(1));
    await until(async () =>
      expect((await listTroubledDeliveries(studio.admin.actor, 1)).total).toBe(0),
    );
    await expectAppError(resendDelivery(studio.admin.actor, items[0]!.id, ip), "not_found");
  });

  it("同一邮箱连续失败两次后列出，之后成功一次就不再列出", async () => {
    const { actor } = studio.customerA;
    const add = (key: string, status: "failed" | "sent") =>
      getDb().insert(notificationDeliveries).values({
        channel: "email",
        recipient: actor.email,
        template: "quoteReceived",
        params: { number: key, summary: "" },
        idempotencyKey: key,
        status,
        ...(status === "sent" && { sentAt: sql`now()` }),
      });
    await add("1", "failed");
    expect(await listMailTroubles(studio.admin.actor)).toEqual([]);
    await add("2", "failed");
    expect(await listMailTroubles(studio.admin.actor)).toEqual([
      expect.objectContaining({ recipient: actor.email, failures: 2 }),
    ]);
    await add("3", "sent");
    expect(await listMailTroubles(studio.admin.actor)).toEqual([]);
  });
});

describe("越权访问：通知与任务", () => {
  it("客户甲看不到也改不了客户乙的通知", async () => {
    const { customerA, customerB } = studio;
    await send(quote(customerB.actor.userId));
    expect(await listInbox(customerA.actor, 1)).toEqual({ items: [], unread: 0, pageCount: 0 });
    const [mine] = (await listInbox(customerB.actor, 1)).items;
    await markRead(customerA.actor, mine!.id);
    await markRead(customerA.actor);
    expect((await listInbox(customerB.actor, 1)).unread).toBe(1);
    await markRead(customerB.actor, mine!.id);
    expect((await listInbox(customerB.actor, 1)).unread).toBe(0);
    expect(await getDb().$count(notifications)).toBe(1);
  });

  it.each(["customerA", "designerA"] as const)("%s 不能查看任务和投递记录，也不能重试", async (who) => {
    const { actor } = studio[who];
    const calls = [
      getJobOverview(actor, jobListSchema.parse({})),
      retryJob(actor, randomUUID(), ip),
      listTroubledDeliveries(actor, 1),
      listMailTroubles(actor),
      resendDelivery(actor, randomUUID(), ip),
    ];
    for (const call of calls) await expectAppError(call, "not_found");
  });
});

describe("过期数据清理", () => {
  it("只删除过期的会话、验证记录和限流计数", async () => {
    const db = getDb();
    const before = await db.$count(sessions);
    const time = { past: sql`now() - interval '1 minute'`, future: sql`now() + interval '1 hour'` };
    const { userId } = studio.customerA.actor;
    for (const [key, expiresAt] of Object.entries(time)) {
      await db.insert(sessions).values({ token: key, userId, expiresAt });
      await db.insert(verifications).values({ identifier: key, value: "x", expiresAt });
      await db.insert(rateLimits).values({ key, count: 1, expiresAt });
    }
    expect(await purgeExpiredCredentials()).toEqual({ sessions: 1, verifications: 1 });
    expect(await purgeExpiredRateLimits()).toBe(1);
    expect(await db.$count(sessions)).toBe(before + 1);
    expect((await db.select().from(verifications)).map((row) => row.identifier)).toEqual(["future"]);
    expect((await db.select().from(rateLimits)).map((row) => row.key)).toEqual(["future"]);
  });
});
