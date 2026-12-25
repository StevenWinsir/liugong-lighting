import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  customerProfiles,
  files,
  inquiries,
  notificationDeliveries,
  quotes,
  rateLimits,
  sessions,
  statusHistory,
  users,
} from "@/db/schema";
import { getProjectFinance, invoiceProfileSchema, saveMyInvoiceProfile } from "@/modules/finance";
import { getActor, requestLoginCode, signInWithCode, updateCustomerProfile } from "@/modules/identity";
import { getInquiry } from "@/modules/inquiry";
import { deliverNotification } from "@/modules/notification";
import { anonymizeExpired, closeAccount, exportPersonalData } from "@/modules/privacy";
import { approveDeliverable, getProject, postMessage } from "@/modules/project";
import { getQuote, rejectQuote } from "@/modules/quote";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { createStudio, resetDatabase, signInAs } from "../support/factory";
import { settle } from "../support/finance";
import { inquiryRow, moveTo, submit, uploadAttachment } from "../support/inquiries";
import { codeFor, cosServer, expectAppError, mailServer, startMail } from "../support/integration";
import {
  acceptedProject,
  addDeliverable,
  evaluatingInquiry,
  ip,
  moveProject,
  quoteRow,
  sentQuote,
  submitVersion,
} from "../support/projects";
import { unzip } from "../support/xlsx";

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
afterAll(async () => {
  await mailServer.stop();
  await cosServer.stop();
  await closeBoss();
  await closeDb();
});

/** 在全部业务表的每一行里找这段文字，返回出现过的“表名”。连 JSON 和数组一起搜。 */
async function tablesContaining(text: string): Promise<string[]> {
  const { rows: tables } = await getDb().execute<{ name: string }>(
    sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`,
  );
  const found: string[] = [];
  for (const { name } of tables) {
    const { rows } = await getDb().execute<{ hit: boolean }>(
      sql`select exists (select 1 from ${sql.identifier(name)} t where strpos(t::text, ${text}) > 0) as hit`,
    );
    if (rows[0]!.hit) found.push(name);
  }
  return found;
}

/** 走一遍真实的验证码登录 */
async function login(email: string) {
  await requestLoginCode(email, ip);
  await signInWithCode({ email, code: codeFor(email) }, new Headers({ "x-real-ip": ip }));
}

const customer = () => studio.customerA.actor;
const close = (confirmation = customer().email, actor = customer(), customerId = customer().userId) =>
  closeAccount(actor, { customerId, confirmation }, ip);

describe("注销账号（R8-T10）", () => {
  it("个人信息从每一张表里消失，合同、报价、收款和项目仍可查", async () => {
    const admin = studio.admin.actor;
    await updateCustomerProfile(
      customer(),
      customer().userId,
      { contactName: "欧阳明月", company: "明月置业", contactPhone: "13712345678", customerType: null, city: "绍兴" },
      ip,
    );
    await saveMyInvoiceProfile(
      customer(),
      invoiceProfileSchema.parse({ title: "欧阳明月工作室", taxNumber: "91330100MA2ABCDE1X", email: "piao@example.com" }),
      ip,
    );
    // 一个已完结并结清的项目，一条谈过没成的询单，一条刚提交的询单
    const done = await acceptedProject(studio, { quote: { recipient: "明月置业" } });
    await postMessage(customer(), { projectId: done.projectId, content: "急事打 13712345678", isInternal: false });
    await settle(admin, done.projectId);
    const deliverableId = await addDeliverable(studio.designerA.actor, done.projectId);
    const { versionId } = await submitVersion(studio.designerA.actor, deliverableId);
    await approveDeliverable(customer(), { deliverableId, versionId }, ip);
    await moveProject(studio, done.projectId, "delivered");
    await moveProject(studio, done.projectId, "completed", { settlementNote: "已结清" });
    const lost = await evaluatingInquiry(studio);
    await uploadAttachment(customer(), lost.id);
    const lostQuote = await sentQuote(studio, lost.id, { recipient: "欧阳明月", title: "明月山庄" });
    await rejectQuote(customer(), { quoteId: lostQuote, version: (await quoteRow(lostQuote)).version, reason: "欧阳明月觉得太贵" }, ip);
    const waiting = await evaluatingInquiry(studio);
    await sentQuote(studio, waiting.id, { recipient: "欧阳明月" });
    const fresh = await submit({ email: customer().email, contactName: "欧阳明月", phone: "13712345678" });
    await getDb()
      .update(inquiries)
      .set({ contactName: "欧阳明月", phone: "13712345678" })
      .where(eq(inquiries.customerId, customer().userId));
    const email = customer().email;
    await login(email); // 验证码和次数限制的记录里也不能留下邮箱
    expect(await tablesContaining(email)).toEqual(expect.arrayContaining(["inquiries", "notification_deliveries", "users"]));

    await close();

    for (const text of [email, "欧阳明月", "13712345678", "piao@example.com", "绍兴"]) {
      expect(await tablesContaining(text), text).toEqual([]);
    }
    // 单位名称只留在依法保存的已成交报价里
    expect(await tablesContaining("明月置业")).toEqual(["quotes"]);
    expect(await inquiryRow(lost.id)).toMatchObject({ contactName: "已去除个人信息", phone: "", email: null, status: "closed" });
    expect(await inquiryRow(fresh.id)).toMatchObject({ status: "invalid", email: null });
    expect(await quoteRow(lostQuote)).toMatchObject({ recipient: "已去除个人信息", pdfFileId: null });
    const attached = await getDb().select().from(files).where(eq(files.scene, "inquiryAttachment"));
    expect(attached.every(({ deletedAt }) => deletedAt !== null)).toBe(true);

    // 业务单据仍可查
    expect((await getProject(admin, done.projectId)).name).toBe("某某大桥泛光照明");
    expect((await getProjectFinance(admin, done.projectId)).contract).toMatchObject({ received: 1_000_000, outstanding: 0 });
    expect(await getQuote(admin, done.quoteId)).toMatchObject({ status: "accepted", recipient: "明月置业" });
    expect((await getInquiry(admin, done.inquiryId)).status).toBe("won");

    // 账号不能再用，原邮箱可以重新注册，看不到以前的内容
    expect(await getActor(studio.customerA.headers)).toBeNull();
    expect(await getDb().$count(sessions, eq(sessions.userId, customer().userId))).toBe(0);
    expect(mailServer.latest(email)?.subject).toContain("账号已注销");
    await getDb().delete(rateLimits); // 跳过一分钟内不能重复获取验证码的限制
    await login(email);
    const [again] = await getDb().select().from(users).where(eq(users.email, email));
    expect(again!.id).not.toBe(customer().userId);
    const { actor: newcomer } = await signInAs(again!.id);
    await expectAppError(getProject(newcomer, done.projectId), "not_found");
    expect(
      (await getDb().select().from(auditLogs).where(eq(auditLogs.action, "customer.account_closed")))[0],
    ).toMatchObject({ objectId: customer().userId, changes: { by: "客户本人" } });
  });

  it("有没结束的项目时不能注销，什么都不改；邮箱输错也不行", async () => {
    const { projectId } = await acceptedProject(studio);
    await expectAppError(close("other@example.com"), "invalid_input", "不一致");
    await expectAppError(close(), "conflict", "还有没结束的项目");
    const [user] = await getDb().select().from(users).where(eq(users.id, customer().userId));
    expect(user!.disabledAt).toBeNull();
    await moveProject(studio, projectId, "terminated", { reason: "停建", settlementNote: "无" });
    await close();
    await expectAppError(close(customer().email), "not_found");
  });

  it("只能注销自己的；设计师不行，管理员可以代办，但不能用来停用员工", async () => {
    const target = customer();
    const { customerB, designerA, admin } = studio;
    await expectAppError(close(target.email, customerB.actor), "not_found");
    await expectAppError(close(target.email, designerA.actor), "not_found");
    await expectAppError(close(designerA.actor.email, admin.actor, designerA.actor.userId), "not_found");
    await close(target.email, admin.actor);
    const [profile] = await getDb().select().from(customerProfiles).where(eq(customerProfiles.userId, target.userId));
    expect(profile).toMatchObject({ company: null, contactName: null });
    expect(profile!.deletedAt).not.toBeNull();
  });

  it("还没发出的邮件不再发送；去掉个人信息的询单不能重新打开或补填", async () => {
    const waiting = await evaluatingInquiry(studio);
    await sentQuote(studio, waiting.id);
    const pending = await getDb()
      .select({ id: notificationDeliveries.id })
      .from(notificationDeliveries)
      .where(and(eq(notificationDeliveries.channel, "email"), eq(notificationDeliveries.status, "pending")));
    expect(pending.length).toBeGreaterThan(0);
    await close();
    mailServer.received.length = 0;
    for (const { id } of pending) await deliverNotification(id, { isLastAttempt: true });
    expect(mailServer.received).toHaveLength(0);
    await expectAppError(moveTo(studio.admin.actor, waiting.id, "evaluating", { reason: "other", note: "客户又联系了" }), "conflict", "已去除个人信息");
  });
});

describe("到期去除个人信息（D8）", () => {
  it("没有成交并且 24 个月没有进展的才处理，重复执行没有影响", async () => {
    const old = await submit({ email: "old@example.com", contactName: "司徒空" });
    await moveTo(studio.admin.actor, old.id, "invalid", { reason: "spam" });
    const recent = await submit({ email: "recent@example.com", contactName: "上官云" });
    const won = await acceptedProject(studio);
    await getDb()
      .update(inquiries)
      .set({ statusChangedAt: sql`now() - interval '25 months'`, createdAt: sql`now() - interval '25 months'` })
      .where(inArray(inquiries.id, [old.id, won.inquiryId]));
    await getDb()
      .update(inquiries)
      .set({ statusChangedAt: sql`now() - interval '23 months'` })
      .where(eq(inquiries.id, recent.id));
    await getDb()
      .update(notificationDeliveries)
      .set({ createdAt: sql`now() - interval '25 months'` })
      .where(eq(notificationDeliveries.recipient, "old@example.com"));
    expect(await anonymizeExpired()).toMatchObject({ anonymizedInquiries: 1 });
    expect(await tablesContaining("old@example.com")).toEqual([]);
    expect(await tablesContaining("司徒空")).toEqual([]);
    expect(await inquiryRow(old.id)).toMatchObject({ status: "invalid", closeReason: "spam", buildingType: expect.any(String) });
    expect((await inquiryRow(recent.id)).contactName).toBe("上官云");
    expect((await inquiryRow(won.inquiryId)).anonymizedAt).toBeNull();
    expect(await anonymizeExpired()).toEqual({ anonymizedInquiries: 0, anonymizedDeliveries: 0 });
  });

  it("状态历史只能换成固定的占位文字，其他修改和删除仍被数据库拒绝", async () => {
    const { id } = await submit();
    await moveTo(studio.admin.actor, id, "invalid", { reason: "spam" });
    const own = and(eq(statusHistory.objectId, id), eq(statusHistory.toStatus, "invalid"));
    await expect(getDb().update(statusHistory).set({ reason: "改掉" }).where(own)).rejects.toThrow();
    await expect(getDb().update(statusHistory).set({ reason: "已去除个人信息", toStatus: "won" }).where(own)).rejects.toThrow();
    await expect(getDb().delete(statusHistory).where(own)).rejects.toThrow();
    await getDb().update(statusHistory).set({ reason: "已去除个人信息" }).where(own);
    await exportPersonalData(customer(), ip); // 留下一条审计
    await expect(getDb().update(auditLogs).set({ changes: null })).rejects.toThrow();
  });

  it("已接受的报价不能借去除个人信息来修改", async () => {
    const { quoteId } = await acceptedProject(studio);
    await expect(getDb().update(quotes).set({ recipient: "已去除个人信息" }).where(eq(quotes.id, quoteId))).rejects.toThrow();
  });
});

describe("下载个人信息副本", () => {
  it("只有自己填写的内容，不含别人的和内部的，并留下审计", async () => {
    const mine = await evaluatingInquiry(studio);
    const { number } = await inquiryRow(mine.id);
    const others = await evaluatingInquiry(studio, studio.customerB.actor);
    const { number: otherNumber } = await inquiryRow(others.id);
    const { name, body } = await exportPersonalData(customer(), ip);
    expect(name).toMatch(/^个人信息-\d{8}\.xlsx$/);
    const sheet = unzip(body)["xl/worksheets/sheet1.xml"]!;
    expect(sheet).toContain(customer().email);
    expect(sheet).toContain(number);
    expect(sheet).not.toContain(otherNumber);
    expect(sheet).not.toContain(studio.customerB.actor.email);
    expect(await getDb().$count(auditLogs, eq(auditLogs.action, "customer.data_exported"))).toBe(1);
    await expectAppError(exportPersonalData(studio.designerA.actor, ip), "not_found");
  });
});
