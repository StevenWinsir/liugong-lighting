import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  contracts,
  inquiries,
  paymentPlans,
  paymentRecords,
  projects,
  quotes,
} from "@/db/schema";
import { reversePayment } from "@/modules/finance";
import { conversionOf, exportReport, exportSchema, getDashboard } from "@/modules/dashboard";
import { auditListSchema, listAuditLogs } from "@/modules/operation";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { createStudio, resetDatabase } from "../support/factory";
import { addContract, pay } from "../support/finance";
import { submit, moveTo } from "../support/inquiries";
import { cosServer, expectAppError, mailServer, startMail } from "../support/integration";
import { acceptedProject, evaluatingInquiry, ip, moveProject, sentQuote } from "../support/projects";
import { unzip } from "../support/xlsx";

let studio: Awaited<ReturnType<typeof createStudio>>;

beforeAll(async () => {
  await startMail();
  await cosServer.start();
});
beforeEach(async () => {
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

const monthFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit" });
const monthOf = (value: Date) => monthFormat.format(value);
const thisMonth = () => monthOf(new Date());

/** 人工统计：把原始数据逐行取出来，在代码里按口径累加，不使用看板的任何查询。 */
async function countByHand(month: string) {
  const db = getDb();
  const [allInquiries, allQuotes, allProjects, records, plans, allContracts] = await Promise.all([
    db.select().from(inquiries),
    db.select().from(quotes),
    db.select().from(projects),
    db.select().from(paymentRecords),
    db.select().from(paymentPlans),
    db.select().from(contracts),
  ]);
  const own = allInquiries.filter((row) => !row.deletedAt && monthOf(row.createdAt) === month);
  let quoted = 0;
  for (const inquiry of allInquiries) {
    const latest = allQuotes
      .filter((quote) => quote.inquiryId === inquiry.id && quote.sentAt)
      .sort((a, b) => b.versionNumber - a.versionNumber)[0];
    if (latest && monthOf(latest.sentAt!) === month) quoted += latest.total;
  }
  let [outstanding, overdue] = [0, 0];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
  for (const plan of plans) {
    const contract = allContracts.find(({ id }) => id === plan.contractId)!;
    if (allProjects.find(({ id }) => id === contract.projectId)!.status === "terminated") continue;
    let rest = plan.amount;
    for (const record of records) if (record.planId === plan.id) rest -= record.amount;
    outstanding += rest;
    if (plan.dueOn && plan.dueOn < today) overdue += rest;
  }
  return {
    figures: {
      inquiries: own.length,
      valid: own.filter(({ status }) => status !== "invalid").length,
      won: own.filter(({ status }) => status === "won").length,
      quoted,
      accepted: allQuotes
        .filter((quote) => quote.status === "accepted" && monthOf(quote.answeredAt!) === month)
        .reduce((sum, { total }) => sum + total, 0),
      received: records.filter(({ receivedOn }) => receivedOn.startsWith(month)).reduce((sum, { amount }) => sum + amount, 0),
      newProjects: allProjects.filter(({ createdAt }) => monthOf(createdAt) === month).length,
    },
    active: allProjects.filter(({ status }) => ["pending", "in_progress", "paused"].includes(status)).length,
    outstanding,
    overdue,
  };
}

describe("经营看板（R8-05）", () => {
  it("R8-T4 每个数字都与逐行人工统计一致，跨月和月底零点按上海时间", async () => {
    const admin = studio.admin.actor;
    // 三个项目：收了部分款且有冲销、逾期未收、已终止；另有重新报价、无效、未成交的询单
    const paid = await acceptedProject(studio);
    const [first, second] = await addContract(admin, paid.projectId);
    const wrong = await pay(admin, first!.id, "1500", { receivedOn: "2026-02-10" });
    await reversePayment(admin, { recordId: wrong, reason: "录错" }, ip);
    await pay(admin, first!.id, "4000", { receivedOn: "2026-02-28" });
    await pay(admin, second!.id, "888.88", { receivedOn: "2026-03-01" });
    const late = await acceptedProject(studio, { start: false, quote: { discount: "0" } });
    await addContract(admin, late.projectId);
    const stopped = await acceptedProject(studio);
    await addContract(admin, stopped.projectId);
    await moveProject(studio, stopped.projectId, "terminated", { reason: "停建", settlementNote: "不收" });
    const requoted = await evaluatingInquiry(studio);
    await sentQuote(studio, requoted.id);
    await moveTo(admin, requoted.id, "evaluating");
    await sentQuote(studio, requoted.id, { discount: "1000" });
    const invalid = await submit();
    await moveTo(admin, invalid.id, "invalid", { reason: "spam" });
    await submit();

    // 挪到不同月份。上海 3 月 1 日零点是 UTC 2 月 28 日 16 点
    const at = async (id: string, time: string) =>
      getDb().update(inquiries).set({ createdAt: new Date(time) }).where(eq(inquiries.id, id));
    await at(paid.inquiryId, "2026-02-28T15:59:59Z");
    await at(late.inquiryId, "2026-02-28T16:00:00Z");
    await at(invalid.id, "2026-03-31T15:59:59Z");
    await getDb().update(projects).set({ createdAt: new Date("2026-02-28T16:00:00Z") }).where(eq(projects.id, late.projectId));

    for (const month of ["2026-02", "2026-03", "2026-04", thisMonth()]) {
      const expected = await countByHand(month);
      const board = await getDashboard(admin, month);
      expect(board.current, month).toEqual({ month, ...expected.figures });
      expect(board.months).toHaveLength(12);
      expect(board.projects.pending + board.projects.inProgress + board.projects.paused).toBe(expected.active);
      expect(board.receivables.outstanding).toBe(expected.outstanding);
      expect(board.receivables.overdue).toBe(expected.overdue);
      // 12 个月里的每一行都要对得上，不只是最后一个月
      for (const row of board.months) expect(row).toEqual({ month: row.month, ...(await countByHand(row.month)).figures });
    }
    const march = (await getDashboard(admin, "2026-03")).current;
    expect(march).toMatchObject({ inquiries: 2, valid: 1, won: 1, received: 88_888, newProjects: 1 });
    expect(conversionOf(march)).toBe(1);
    expect(conversionOf({ valid: 0, won: 0 })).toBeNull();
    expect((await getDashboard(admin, "2026-02")).current).toMatchObject({ inquiries: 1, received: 400_000 });
  });

  it("以后的月份按本月显示；没有数据时全部为 0；只有管理员能看", async () => {
    const board = await getDashboard(studio.admin.actor, "2999-01");
    expect(board.month).toBe(thisMonth());
    expect(board.current).toMatchObject({ inquiries: 0, quoted: 0, received: 0 });
    for (const { actor } of [studio.designerA, studio.customerA]) await expectAppError(getDashboard(actor), "not_found");
  });
});

describe("导出 Excel（R8-06）", () => {
  const exported = async (kind: string, range: Record<string, string> = {}) =>
    exportReport(studio.admin.actor, exportSchema.parse({ kind, ...range }), ip);

  it("三种导出内容正确，公式被转义，金额合计与系统一致，每次都有审计", async () => {
    const { projectId, inquiryId } = await acceptedProject(studio);
    await getDb().update(inquiries).set({ contactName: '=cmd|"/c calc"!A1' }).where(eq(inquiries.id, inquiryId));
    const [first] = await addContract(studio.admin.actor, projectId);
    const wrong = await pay(studio.admin.actor, first!.id, "100.10", { payer: "+某某公司" });
    await reversePayment(studio.admin.actor, { recordId: wrong, reason: "录错" }, ip);
    await pay(studio.admin.actor, first!.id, "4000");

    const inquiry = await exported("inquiries");
    expect(inquiry.name).toMatch(/^询单-\d{8}\.xlsx$/);
    const sheet = unzip(inquiry.body)["xl/worksheets/sheet1.xml"]!;
    expect(sheet).toContain(`'=cmd|"/c calc"!A1`);
    expect(sheet).toContain("已成交");
    expect(sheet).not.toContain("<f>");
    const projectSheet = unzip((await exported("projects")).body)["xl/worksheets/sheet1.xml"]!;
    expect(projectSheet).toContain("<v>10000</v>");
    expect(projectSheet).toContain("<v>6000</v>");
    const paymentSheet = unzip((await exported("payments")).body)["xl/worksheets/sheet1.xml"]!;
    const amounts = [...paymentSheet.matchAll(/<c r="C\d+" s="2"><v>([-\d.]+)<\/v>/g)].map((match) => Number(match[1]));
    expect(amounts).toEqual([100.1, -100.1, 4000]);
    expect(paymentSheet).toContain("'+某某公司");
    const logs = await getDb().select().from(auditLogs).where(eq(auditLogs.action, "report.exported")).orderBy(asc(auditLogs.createdAt));
    expect(logs.map(({ objectId, actorId, changes }) => [objectId, actorId, (changes as { rows: number }).rows])).toEqual([
      ["inquiries", studio.admin.actor.userId, 1],
      ["projects", studio.admin.actor.userId, 1],
      ["payments", studio.admin.actor.userId, 3],
    ]);
  });

  it("按日期筛选，起止当天都包含；设计师和客户不能导出，也不留审计", async () => {
    const inquiry = await submit();
    await getDb().update(inquiries).set({ createdAt: new Date("2026-02-28T16:00:00Z") }).where(eq(inquiries.id, inquiry.id));
    const rowsIn = async (from: string, to: string) =>
      unzip((await exported("inquiries", { from, to })).body)["xl/worksheets/sheet1.xml"]!.split("<row ").length - 2;
    expect(await rowsIn("2026-03-01", "2026-03-01")).toBe(1);
    expect(await rowsIn("2026-02-28", "2026-02-28")).toBe(0);
    expect(exportSchema.safeParse({ kind: "inquiries", from: "2026-03-02", to: "2026-03-01" }).success).toBe(false);
    expect(exportSchema.safeParse({ kind: "users" }).success).toBe(false);
    await getDb().execute(sql`truncate audit_logs`);
    for (const { actor } of [studio.designerA, studio.customerA]) {
      await expectAppError(exportReport(actor, exportSchema.parse({ kind: "inquiries" }), ip), "not_found");
    }
    expect(await getDb().$count(auditLogs)).toBe(0);
  });
});

describe("审计日志查看", () => {
  it("新的在前，可按对象、人、日期筛选；只有管理员能看", async () => {
    const { projectId } = await acceptedProject(studio);
    await addContract(studio.admin.actor, projectId);
    const list = (query: Record<string, string> = {}) => listAuditLogs(studio.admin.actor, auditListSchema.parse(query));
    const all = await list();
    expect(all.items[0]).toMatchObject({ actionLabel: "登记合同", objectLabel: "项目", actorName: "负责人" });
    const own = await list({ object: projectId });
    expect(own.items.every(({ objectId }) => objectId === projectId)).toBe(true);
    expect(own.total).toBeLessThan(all.total);
    expect((await list({ actor: studio.customerA.actor.userId })).items.map(({ actionLabel }) => actionLabel)).toContain("客户接受报价");
    expect((await list({ to: "2020-01-01" })).total).toBe(0);
    expect((await list({ type: "nonsense" })).total).toBe(all.total);
    for (const { actor } of [studio.designerA, studio.customerA]) {
      await expectAppError(listAuditLogs(actor, auditListSchema.parse({})), "not_found");
    }
  });
});
