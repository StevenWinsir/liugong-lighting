import { and, count, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  auditLogs,
  notificationDeliveries,
  notifications,
  offlineVouchers,
  projects,
  quoteItems,
  quotes,
  siteSettings,
  statusHistory,
} from "@/db/schema";
import { createDownload } from "@/modules/file";
import type { Actor } from "@/modules/identity";
import { getMyProject } from "@/modules/project";
import {
  acceptQuote,
  createQuoteDraft,
  expireQuotes,
  findMyLatestQuote,
  generateQuotePdf,
  getMyQuote,
  getQuote,
  getQuoteBoard,
  listAwaitingQuotes,
  listInquiryQuotes,
  listMyQuotes,
  listQuotes,
  offlineAnswerSchema,
  quoteDraftSchema,
  quoteListSchema,
  recordOfflineAnswer,
  rejectQuote,
  remindQuotes,
  saveQuoteDraft,
  sendQuote,
  voidQuoteDraft,
} from "@/modules/quote";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { createStudio, resetDatabase } from "../support/factory";
import { inquiryRow, moveTo, saveSetting } from "../support/inquiries";
import { cosServer, expectAppError, mailServer, startMail } from "../support/integration";
import {
  draftQuote,
  evaluatingInquiry,
  ip,
  quoteContent,
  quoteRow,
  send,
  sentQuote,
  STATEMENT,
  uploadVoucher,
} from "../support/projects";

let studio: Awaited<ReturnType<typeof createStudio>>;

beforeAll(async () => {
  await startMail();
  await cosServer.start();
});
beforeEach(async () => {
  mailServer.received.length = 0;
  await cosServer.reset();
  await resetDatabase();
  studio = await createStudio();
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await mailServer.stop();
  await cosServer.stop();
  await closeBoss();
  await closeDb();
});

const answer = async (quoteId: string) => ({ quoteId, version: (await quoteRow(quoteId)).version });
const projectCount = async () => (await getDb().select({ value: count() }).from(projects))[0]!.value;
/** 让一份已发送的报价看起来是过去发出的。锁定触发器在测试库里临时停用 */
const setValidUntil = async (quoteId: string, offsetDays: number) => {
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`alter table quotes disable trigger quotes_locked`);
    await tx.execute(
      sql`update quotes set valid_until = (now() at time zone 'Asia/Shanghai')::date + ${offsetDays}::int where id = ${quoteId}`,
    );
    await tx.execute(sql`alter table quotes enable trigger quotes_locked`);
  });
};

describe("编制报价（R7-01）", () => {
  it("从询单带入名称、客户和服务，默认值来自配置；重复点只有一份草稿", async () => {
    const { id } = await evaluatingInquiry(studio);
    const created = await Promise.all([
      createQuoteDraft(studio.designerA.actor, id),
      createQuoteDraft(studio.admin.actor, id),
    ]);
    expect(created[0].quoteId).toBe(created[1].quoteId);
    const quote = await getQuote(studio.designerB.actor, created[0].quoteId);
    expect(quote).toMatchObject({
      status: "draft",
      versionNumber: 1,
      title: "某某大桥",
      validDays: 15,
      includedRevisions: 3,
      taxRate: null,
      total: 0,
      paymentMilestones: [
        expect.objectContaining({ percent: 40 }),
        expect.objectContaining({ percent: 30 }),
        expect.objectContaining({ percent: 30 }),
      ],
    });
    expect(quote.number).toMatch(/^BJ\d{11}$/);
    expect(quote.items).toHaveLength(2);
    // 列出发送前还缺什么
    expect(quote.missing.join()).toMatch(/税率.*总额.*时间安排/);
  });

  it("R7-T2 浏览器改了总额也没用，服务端按明细重算", async () => {
    const { id } = await evaluatingInquiry(studio);
    const { quoteId } = await createQuoteDraft(studio.designerA.actor, id);
    const tampered = {
      ...quoteContent({ subtotal: 1, tax: 0, total: 1 }),
      ...(await answer(quoteId)),
    };
    await saveQuoteDraft(studio.designerA.actor, quoteDraftSchema.parse(tampered), ip);
    // 2.5 × 1234.56 = 3086.40；加 8000，减 86.40，得 11000.00；税 660.00
    expect(await quoteRow(quoteId)).toMatchObject({ subtotal: 1108640, discount: 8640, tax: 66000, total: 1166000 });
    const { paymentMilestones } = await quoteRow(quoteId);
    expect(paymentMilestones.map(({ amount }) => amount)).toEqual([466400, 349800, 349800]);
    // 就算绕过程序直接写库，金额对不上也写不进去
    await expect(getDb().update(quotes).set({ total: 1 }).where(eq(quotes.id, quoteId))).rejects.toThrow();
    await expect(getDb().update(quoteItems).set({ amount: 1 }).where(eq(quoteItems.quoteId, quoteId))).rejects.toThrow();
  });

  it("两个人同时编辑，后保存的得到提示，不会覆盖", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await draftQuote(studio, id);
    const input = quoteDraftSchema.parse({ ...quoteContent(), ...(await answer(quoteId)) });
    await saveQuoteDraft(studio.admin.actor, input, ip);
    await expectAppError(saveQuoteDraft(studio.designerA.actor, input, ip), "conflict", "刚被其他人改过");
  });

  it("新提交、已结束的询单不能编制报价", async () => {
    const { id } = await evaluatingInquiry(studio);
    await moveTo(studio.admin.actor, id, "closed", { reason: "price" });
    await expectAppError(createQuoteDraft(studio.admin.actor, id), "conflict", "已经结束");
  });

  it("客户看不到草稿，也不能编制、保存、发送、作废", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await draftQuote(studio, id);
    const { actor } = studio.customerA;
    const input = quoteDraftSchema.parse({ ...quoteContent(), ...(await answer(quoteId)) });
    await expectAppError(getMyQuote(actor, quoteId), "not_found");
    await expectAppError(createQuoteDraft(actor, id), "not_found");
    await expectAppError(saveQuoteDraft(actor, input, ip), "not_found");
    for (const who of [actor, studio.designerA.actor]) {
      await expectAppError(sendQuote(who, await answer(quoteId), ip), "not_found");
      await expectAppError(voidQuoteDraft(who, await answer(quoteId), ip), "not_found");
    }
  });

  it("作废的草稿不再使用，版本号不重复", async () => {
    const { id } = await evaluatingInquiry(studio);
    const first = await draftQuote(studio, id);
    await voidQuoteDraft(studio.admin.actor, await answer(first), ip);
    const { quoteId } = await createQuoteDraft(studio.designerA.actor, id);
    const [before, after] = [await quoteRow(first), await quoteRow(quoteId)];
    expect([before.status, before.versionNumber, after.versionNumber]).toEqual(["voided", 1, 2]);
    expect(after.number).toBe(before.number);
  });
});

describe("发送与版本（R7-02）", () => {
  it("R7-T14 没有作品说明时不能发送；填好后发送，说明随报价固定下来", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await draftQuote(studio, id);
    await expectAppError(send(studio, quoteId), "conflict", "作品说明还没有填写");
    await saveSetting("works", "statement", "");
    await expectAppError(send(studio, quoteId), "conflict", "作品说明还没有填写");
    expect((await quoteRow(quoteId)).status).toBe("draft");
    await saveSetting("works", "statement", STATEMENT);
    await send(studio, quoteId);
    await saveSetting("works", "statement", "以后改过的说明");
    expect(await quoteRow(quoteId)).toMatchObject({ status: "sent", statementText: STATEMENT });
  });

  it("缺税率、时间安排，或有单价没填，都不能发送，一次说全", async () => {
    await saveSetting("works", "statement", STATEMENT);
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await draftQuote(studio, id, {
      taxRate: "",
      schedule: "",
      items: [
        { name: "效果图", quantity: "1", unit: "张", unitPrice: "100" },
        { name: "现场调试", quantity: "1", unit: "次", unitPrice: "0" },
      ],
      discount: "0",
    });
    await expect(send(studio, quoteId)).rejects.toThrow(/税率.*时间安排.*现场调试/);
  });

  it("发送后询单转为已报价，客户收到站内通知和邮件，内容里没有金额", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    expect((await inquiryRow(id)).status).toBe("quoted");
    const [notice] = await getDb()
      .select()
      .from(notifications)
      .where(and(eq(notifications.recipientId, studio.customerA.actor.userId), eq(notifications.type, "quoteReceived")));
    expect(notice!.href).toBe(`/portal/quotes/${quoteId}`);
    const [mail] = await getDb().select().from(notificationDeliveries).where(eq(notificationDeliveries.template, "quoteReceived"));
    expect(mail).toMatchObject({ channel: "email", recipient: "customer-a@example.com" });
    expect(JSON.stringify([notice, mail])).not.toMatch(/11,?660|1166000/);
    const { rows } = await getDb().execute(sql`select data from pgboss.job where name = 'quotePdf'`);
    expect(rows).toEqual([{ data: { quoteId } }]);
  });

  it("R7-T3 发送后不能修改：业务层拒绝，直接改库也被拒绝；新建版本后旧版仍可查看", async () => {
    const { id } = await evaluatingInquiry(studio);
    const first = await sentQuote(studio, id);
    const input = quoteDraftSchema.parse({ ...quoteContent({ discount: "0" }), ...(await answer(first)) });
    await expectAppError(saveQuoteDraft(studio.admin.actor, input, ip), "conflict", "请新建版本");
    await expectAppError(voidQuoteDraft(studio.admin.actor, await answer(first), ip), "conflict");
    await expect(getDb().update(quotes).set({ notes: "偷改" }).where(eq(quotes.id, first))).rejects.toThrow();
    await expect(getDb().update(quoteItems).set({ name: "偷改" }).where(eq(quoteItems.quoteId, first))).rejects.toThrow();
    await expect(getDb().delete(quoteItems).where(eq(quoteItems.quoteId, first))).rejects.toThrow();
    await expect(getDb().delete(quotes).where(eq(quotes.id, first))).rejects.toThrow();

    const second = await sentQuote(studio, id, { discount: "1086.4" });
    expect([(await quoteRow(first)).status, (await quoteRow(second)).status]).toEqual(["superseded", "sent"]);
    const old = await getMyQuote(studio.customerA.actor, first);
    expect(old).toMatchObject({ versionNumber: 1, total: 1166000, isAnswerable: false });
    const current = await getMyQuote(studio.customerA.actor, second);
    expect(current).toMatchObject({ versionNumber: 2, number: old.number, isAnswerable: true });
    expect(current.versions.map(({ versionNumber }) => versionNumber)).toEqual([2, 1]);
    expect(current.previous).toMatchObject({ versionNumber: 1, discount: 8640 });
  });

  it("新版本从上一版复制；草稿不影响客户手里有效的旧版", async () => {
    const { id } = await evaluatingInquiry(studio);
    const first = await sentQuote(studio, id);
    const { quoteId } = await createQuoteDraft(studio.designerA.actor, id);
    expect(await getQuote(studio.admin.actor, quoteId)).toMatchObject({
      versionNumber: 2,
      total: 1166000,
      schedule: "首笔款到账后 20 个工作日",
      statementText: null,
    });
    expect((await getMyQuote(studio.customerA.actor, first)).versions).toHaveLength(1);
    expect((await getMyQuote(studio.customerA.actor, first)).isAnswerable).toBe(true);
    expect(await listInquiryQuotes(studio.designerB.actor, id)).toHaveLength(2);
  });

  it("页面打开后草稿又被改过，按旧内容发送会被拒绝；询单在等资料时不能发", async () => {
    await saveSetting("works", "statement", STATEMENT);
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await draftQuote(studio, id);
    const stale = await answer(quoteId);
    await saveQuoteDraft(studio.designerA.actor, quoteDraftSchema.parse({ ...quoteContent(), ...stale }), ip);
    await expectAppError(sendQuote(studio.admin.actor, stale, ip), "conflict", "刚被其他人改过");
    await moveTo(studio.admin.actor, id, "awaiting_info", { missingInfo: "立面图" });
    await expectAppError(send(studio, quoteId), "conflict", "等客户补充资料");
  });
});

describe("客户答复与自动立项（R7-04、R7-05）", () => {
  it("接受：记录账号、时间、IP 和版本，询单成交，项目建立", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    const { actor } = studio.customerA;
    const { projectId } = await acceptQuote(actor, await answer(quoteId), ip);
    expect(await quoteRow(quoteId)).toMatchObject({
      status: "accepted",
      answerChannel: "customer",
      answeredBy: actor.userId,
      answeredAt: expect.any(Date),
      answerIp: ip,
    });
    expect((await inquiryRow(id)).status).toBe("won");
    const project = await getMyProject(actor, projectId);
    expect(project).toMatchObject({ name: "某某大桥泛光照明", status: "pending", quoteId });
    expect(project.number).toMatch(/^XM\d{11}$/);
    const [row] = await getDb().select().from(projects);
    expect(row).toMatchObject({ managerId: studio.designerA.actor.userId, customerId: actor.userId });
    // 答复记录写入后不能再改
    await expect(getDb().update(quotes).set({ answerIp: "1.1.1.1" }).where(eq(quotes.id, quoteId))).rejects.toThrow();
  });

  it("R7-T4 停在旧版页面点接受，被拒绝并提示看新版", async () => {
    const { id } = await evaluatingInquiry(studio);
    const first = await sentQuote(studio, id);
    const opened = await answer(first);
    await sentQuote(studio, id, { discount: "0" });
    await expectAppError(acceptQuote(studio.customerA.actor, opened, ip), "conflict", "请查看最新报价");
    expect(await projectCount()).toBe(0);
    expect((await inquiryRow(id)).status).toBe("quoted");
  });

  it("R7-T5 同时点 10 次接受，只产生一个项目，都得到同一个项目", async () => {
    const { id } = await evaluatingInquiry(studio);
    const input = await answer(await sentQuote(studio, id));
    const results = await Promise.all(
      Array.from({ length: 10 }, () => acceptQuote(studio.customerA.actor, input, ip)),
    );
    expect(new Set(results.map(({ projectId }) => projectId)).size).toBe(1);
    expect(await projectCount()).toBe(1);
  });

  it("接受的同时发出新版：只有一边成功，不会两边都算数", async () => {
    const { id } = await evaluatingInquiry(studio);
    const first = await sentQuote(studio, id);
    const second = await draftQuote(studio, id, { discount: "0" });
    const results = await Promise.allSettled([
      acceptQuote(studio.customerA.actor, await answer(first), ip),
      sendQuote(studio.admin.actor, await answer(second), ip),
    ]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    const states = [(await quoteRow(first)).status, (await quoteRow(second)).status];
    expect([["accepted", "draft"], ["superseded", "sent"]]).toContainEqual(states);
    expect(await projectCount()).toBe(states[0] === "accepted" ? 1 : 0);
  });

  it("立项失败时，报价和询单也不改变", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    await getDb().execute(sql`alter table projects add constraint test_block check (name = '') not valid`);
    try {
      await expect(acceptQuote(studio.customerA.actor, await answer(quoteId), ip)).rejects.toThrow();
    } finally {
      await getDb().execute(sql`alter table projects drop constraint test_block`);
    }
    expect((await quoteRow(quoteId)).status).toBe("sent");
    expect((await inquiryRow(id)).status).toBe("quoted");
  });

  it("过了有效期不能接受；定时任务改为已过期并提醒工作室；之后可以发新版", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    await setValidUntil(quoteId, 0);
    expect((await getMyQuote(studio.customerA.actor, quoteId)).isAnswerable).toBe(true);
    await expireQuotes();
    expect((await quoteRow(quoteId)).status).toBe("sent");
    await setValidUntil(quoteId, -1);
    await expectAppError(acceptQuote(studio.customerA.actor, await answer(quoteId), ip), "conflict", "已经过期");
    await expireQuotes();
    await expireQuotes();
    expect((await quoteRow(quoteId)).status).toBe("expired");
    const notices = await getDb().select().from(notifications).where(eq(notifications.type, "quoteReminder"));
    expect(notices.map(({ recipientId }) => recipientId).sort()).toEqual(
      [studio.designerA.actor.userId, studio.admin.actor.userId].sort(),
    );
    await sentQuote(studio, id);
    expect((await quoteRow(quoteId)).status).toBe("superseded");
  });

  it("拒绝要留原因，工作室收到提醒，之后可以重新报价", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    await rejectQuote(studio.customerA.actor, { ...(await answer(quoteId)), reason: "超出预算" }, ip);
    expect(await quoteRow(quoteId)).toMatchObject({ status: "rejected", answerNote: "超出预算", answerIp: ip });
    expect((await inquiryRow(id)).status).toBe("quoted");
    expect(await getQuoteBoard(studio.designerA.actor)).toEqual({ waiting: 0, unanswered: 1 });
    await expectAppError(acceptQuote(studio.customerA.actor, await answer(quoteId), ip), "conflict", "已经答复过");
    await sentQuote(studio, id);
    expect((await quoteRow(quoteId)).status).toBe("superseded");
  });

  it("询单被移出已报价后，原报价停止使用", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    await moveTo(studio.admin.actor, id, "evaluating", { reason: "" });
    await expectAppError(acceptQuote(studio.customerA.actor, await answer(quoteId), ip), "conflict", "停止使用");
    expect(await listAwaitingQuotes(studio.customerA.actor)).toEqual([]);
  });
});

describe("线下确认（R7-T6）", () => {
  const offline = async (quoteId: string, extra: Record<string, unknown>) =>
    offlineAnswerSchema.parse({ ...(await answer(quoteId)), answer: "accepted", note: "客户在微信里确认", ...extra });

  it("管理员和设计师都不能代客户点接受或拒绝", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    for (const { actor } of [studio.admin, studio.designerA]) {
      await expectAppError(acceptQuote(actor, await answer(quoteId), ip), "not_found");
      await expectAppError(rejectQuote(actor, { ...(await answer(quoteId)), reason: "代点" }, ip), "not_found");
    }
    expect((await quoteRow(quoteId)).status).toBe("sent");
  });

  it("凭证可用才能登记；登记后写明是线下确认和登记人，客户看不到经过和凭证", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    const { admin, customerA } = studio;
    await expectAppError(
      recordOfflineAnswer(admin.actor, await offline(quoteId, { fileIds: [crypto.randomUUID()] }), ip),
      "conflict",
    );
    expect(await projectCount()).toBe(0);
    const fileId = await uploadVoucher(admin.actor);
    const input = await offline(quoteId, { fileIds: [fileId] });
    await expectAppError(recordOfflineAnswer(studio.designerA.actor, input, ip), "not_found");
    const { projectId } = await recordOfflineAnswer(admin.actor, input, ip);
    expect(projectId).toEqual(expect.any(String));
    expect(await quoteRow(quoteId)).toMatchObject({
      status: "accepted",
      answerChannel: "offline",
      answeredBy: admin.actor.userId,
    });
    expect(await getDb().select().from(offlineVouchers)).toMatchObject([{ quoteId, fileId }]);
    const [history] = await getDb()
      .select()
      .from(statusHistory)
      .where(and(eq(statusHistory.objectId, quoteId), eq(statusHistory.toStatus, "accepted")));
    expect(history).toMatchObject({ actorId: admin.actor.userId, reason: "线下确认：客户在微信里确认" });
    expect((await getQuote(admin.actor, quoteId)).vouchers).toMatchObject([{ fileId }]);
    expect((await getQuote(studio.designerA.actor, quoteId)).vouchers).toEqual([]);
    const seen = await getMyQuote(customerA.actor, quoteId);
    expect(seen.answerChannel).toBe("offline");
    expect(JSON.stringify(seen)).not.toMatch(/微信|签字确认|负责人/);
    await expectAppError(createDownload(customerA.actor, fileId, { mode: "inline", ip }), "not_found");
  });

  it("客户没有账号时也能登记，之后用询单上的邮箱登录就能看到报价和项目", async () => {
    const { id } = await evaluatingInquiry(studio, null);
    await getDb().execute(sql`update inquiries set email = ${studio.customerB.actor.email} where id = ${id}`);
    const quoteId = await sentQuote(studio, id);
    const { projectId } = await recordOfflineAnswer(
      studio.admin.actor,
      await offline(quoteId, { fileIds: [await uploadVoucher(studio.admin.actor)] }),
      ip,
    );
    expect((await listMyQuotes(studio.customerB.actor, 1)).items).toMatchObject([{ id: quoteId }]);
    expect((await getMyProject(studio.customerB.actor, projectId!)).id).toBe(projectId);
    await expectAppError(getMyProject(studio.customerA.actor, projectId!), "not_found");
  });
});

describe("报价单 PDF（R7-03）", () => {
  it("生成一次后固定；客户和员工能下载，别的客户不能", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    await generateQuotePdf(quoteId);
    const { pdfFileId } = await quoteRow(quoteId);
    await generateQuotePdf(quoteId);
    expect((await quoteRow(quoteId)).pdfFileId).toBe(pdfFileId);
    const url = await createDownload(studio.customerA.actor, pdfFileId!, { mode: "inline", ip });
    const body = Buffer.from(await (await fetch(url)).arrayBuffer());
    expect(body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(body.length).toBeLessThan(500_000);
    for (const who of [studio.designerB, studio.admin]) {
      await expect(createDownload(who.actor, pdfFileId!, { mode: "attachment", ip })).resolves.toContain("http");
    }
    await expectAppError(createDownload(studio.customerB.actor, pdfFileId!, { mode: "inline", ip }), "not_found");
  });

  it("草稿不生成", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await draftQuote(studio, id);
    await generateQuotePdf(quoteId);
    expect((await quoteRow(quoteId)).pdfFileId).toBeNull();
  });
});

describe("查看范围", () => {
  it("R7-T11 客户取得的内容里没有内部备注、员工姓名和其他客户的信息", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    const { actor } = studio.customerA;
    const seen = JSON.stringify([
      await getMyQuote(actor, quoteId),
      await listMyQuotes(actor, 1),
      await listAwaitingQuotes(actor),
    ]);
    expect(seen).not.toMatch(/九折|internalNote|设计师甲|负责人|customer-b|answerIp|createdBy/);
  });

  it("E7 客户乙看不到、答复不了客户甲的报价，员工页面的查询对客户关闭", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    const other: Actor = studio.customerB.actor;
    await expectAppError(getMyQuote(other, quoteId), "not_found");
    await expectAppError(acceptQuote(other, await answer(quoteId), ip), "not_found");
    await expectAppError(rejectQuote(other, { ...(await answer(quoteId)), reason: "越权" }, ip), "not_found");
    expect((await listMyQuotes(other, 1)).items).toEqual([]);
    expect(await findMyLatestQuote(other, id)).toBeNull();
    for (const call of [
      () => getQuote(studio.customerA.actor, quoteId),
      () => listQuotes(studio.customerA.actor, quoteListSchema.parse({})),
      () => listInquiryQuotes(studio.customerA.actor, id),
      () => getQuoteBoard(studio.customerA.actor),
    ]) {
      await expectAppError(call(), "not_found");
    }
    expect(await findMyLatestQuote(studio.customerA.actor, id)).toBe(quoteId);
  });

  it("后台列表可以筛选和搜索，默认不列出被替代的版本", async () => {
    const { id, number } = await evaluatingInquiry(studio);
    await sentQuote(studio, id);
    await sentQuote(studio, id, { title: "百分百%大桥" });
    const list = (query: Record<string, string> = {}) => listQuotes(studio.designerB.actor, quoteListSchema.parse(query));
    expect(await list()).toMatchObject({ total: 1, pageCount: 1, items: [{ versionNumber: 2, status: "sent" }] });
    expect((await list({ status: "superseded" })).items).toMatchObject([{ versionNumber: 1 }]);
    expect((await list({ q: "%大" })).items).toHaveLength(1);
    expect((await list({ q: number })).items).toHaveLength(1);
    expect((await list({ q: "没有" })).items).toEqual([]);
  });
});

describe("提醒（R7-12）", () => {
  it("到期前三天提醒客户和负责人，同一份只提醒一次", async () => {
    const { id } = await evaluatingInquiry(studio);
    const quoteId = await sentQuote(studio, id);
    const reminders = () => getDb().select().from(notifications).where(eq(notifications.type, "quoteReminder"));
    await setValidUntil(quoteId, 4);
    await remindQuotes();
    expect(await reminders()).toEqual([]);
    await setValidUntil(quoteId, 3);
    await remindQuotes();
    await remindQuotes();
    expect((await reminders()).map(({ recipientId }) => recipientId).sort()).toEqual(
      [studio.customerA, studio.designerA, studio.admin].map(({ actor }) => actor.userId).sort(),
    );
  });
});

it("报价的关键操作都有审计，且不写入内部备注", async () => {
  const { id } = await evaluatingInquiry(studio);
  const quoteId = await sentQuote(studio, id);
  await acceptQuote(studio.customerA.actor, await answer(quoteId), ip);
  const audits = await getDb().select().from(auditLogs);
  expect(audits.map(({ action }) => action)).toEqual(
    expect.arrayContaining(["quote.saved", "quote.sent", "quote.accepted", "project.created"]),
  );
  expect(JSON.stringify(audits)).not.toContain("九折");
  expect(await getDb().select().from(siteSettings)).toHaveLength(1);
});
