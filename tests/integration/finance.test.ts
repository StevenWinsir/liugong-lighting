import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  files,
  finalReleases,
  invoices,
  notificationDeliveries,
  notifications,
  paymentPlans,
  paymentRecords,
  projects,
} from "@/db/schema";
import { createDownload } from "@/modules/file";
import {
  createInvoice,
  getMyInvoiceProfile,
  getMyProjectFinance,
  getProjectFinance,
  getReceivables,
  invoiceIssueSchema,
  invoiceProfileSchema,
  invoiceSchema,
  issueInvoice,
  listPayments,
  paymentListSchema,
  paymentSchema,
  recordPayment,
  remindPayments,
  removeContractFile,
  reversePayment,
  saveContract,
  saveMyInvoiceProfile,
  voidInvoice,
} from "@/modules/finance";
import {
  approveDeliverable,
  finalReleaseSchema,
  getFinalAccess,
  getMyDeliverable,
  releaseFinals,
  revokeRelease,
  transitionProject,
} from "@/modules/project";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { createStudio, resetDatabase } from "../support/factory";
import { addContract, contractInput, pay, plansOf, settle, threePlans } from "../support/finance";
import { cosServer, expectAppError, mailServer, startMail } from "../support/integration";
import {
  acceptedProject,
  addDeliverable,
  ip,
  moveProject,
  projectRow,
  submitVersion,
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
afterAll(async () => {
  await mailServer.stop();
  await cosServer.stop();
  await closeBoss();
  await closeDb();
});

const financeOf = (projectId: string) => getProjectFinance(studio.admin.actor, projectId);
const actionsOf = async (projectId: string) =>
  (await getDb().select().from(auditLogs).where(eq(auditLogs.objectId, projectId)).orderBy(asc(auditLogs.createdAt))).map(
    ({ action }) => action,
  );
/** 数据库直接拒绝，错误文字在最里层 */
const expectDatabaseError = async (action: Promise<unknown>, text: string) => {
  const error = await action.then(
    () => null,
    (reason: Error & { cause?: Error }) => reason,
  );
  expect(`${error?.message} ${error?.cause?.message}`).toContain(text);
};

/** 一个项目，客户已经确认了一项成果。 */
async function approvedProject() {
  const project = await acceptedProject(studio);
  const deliverableId = await addDeliverable(studio.designerA.actor, project.projectId);
  const version = await submitVersion(studio.designerA.actor, deliverableId);
  const approve = () =>
    approveDeliverable(studio.customerA.actor, { deliverableId, versionId: version.versionId }, ip);
  return { ...project, deliverableId, ...version, approve };
}
const download = (fileId: string) => createDownload(studio.customerA.actor, fileId, { mode: "attachment", ip });

describe("合同与收款计划（R8-01、R8-02）", () => {
  it("R8-T1 节点合计不等于合同金额时不能保存，并说明差多少", async () => {
    const { projectId } = await acceptedProject(studio);
    const wrong = [threePlans[0], { ...threePlans[1], amount: "3000" }, threePlans[2]];
    expect(() => contractInput(projectId, { plans: wrong })).toThrow("还差");
    // 绕过输入规则，数据库在提交时仍然拒绝，什么都没有留下
    const input = contractInput(projectId);
    input.plans[1]!.amount -= 50;
    await expectDatabaseError(saveContract(studio.admin.actor, input, ip), "合同金额");
    expect((await financeOf(projectId)).contract).toBeNull();
    // 登记以后直接改节点或合同金额，数据库同样拒绝
    const [plan] = await addContract(studio.admin.actor, projectId);
    await expectDatabaseError(
      getDb().update(paymentPlans).set({ amount: 1 }).where(eq(paymentPlans.id, plan!.id)),
      "合同金额",
    );
  });

  it("按已接受的报价带入金额和节点；编号自动生成，也可以自己填，不能重复", async () => {
    const { projectId, quoteId } = await acceptedProject(studio);
    const { draft } = await financeOf(projectId);
    expect(draft.plans.map(({ name }) => name)).toEqual(["签约", "方案确认", "交付前"]);
    expect(draft.plans.reduce((sum, { amount }) => sum + amount, 0)).toBe(draft.amount);
    await addContract(studio.admin.actor, projectId);
    const { contract } = await financeOf(projectId);
    expect(contract!.number).toMatch(/^HT\d{11}$/);
    expect(contract).toMatchObject({ amount: 1_000_000, received: 0, outstanding: 1_000_000, overdue: 400_000 });
    const other = await acceptedProject(studio);
    expect(other.quoteId).not.toBe(quoteId);
    await expectAppError(addContract(studio.admin.actor, other.projectId, { number: contract!.number }), "conflict", "已经用在");
  });

  it("两人同时修改时后保存的一方得到提示；收过款的节点不能删，应收不能小于已收", async () => {
    const { projectId } = await acceptedProject(studio);
    const plans = await addContract(studio.admin.actor, projectId);
    await expectAppError(addContract(studio.admin.actor, projectId), "conflict", "刚被其他人改过");
    await pay(studio.admin.actor, plans[0]!.id, "1500");
    const kept = threePlans.map((plan, index) => ({ ...plan, id: plans[index]!.id }));
    await expectAppError(
      addContract(studio.admin.actor, projectId, { version: 1, amount: "6000", plans: kept.slice(1) }),
      "conflict",
      "已经登记过收款",
    );
    await expectAppError(
      addContract(studio.admin.actor, projectId, {
        version: 1,
        amount: "7000",
        plans: [{ ...kept[0]!, amount: "1000" }, kept[1], kept[2]],
      }),
      "conflict",
      "已收",
    );
    // 调整顺序、改名和增加节点都可以，已收的钱跟着节点走
    await addContract(studio.admin.actor, projectId, {
      version: 1,
      amount: "11000",
      plans: [kept[1], { ...kept[0]!, name: "首付款" }, kept[2], { name: "增项", amount: "1000" }],
    });
    expect((await financeOf(projectId)).plans.map(({ name, received }) => [name, received])).toEqual([
      ["方案确认", 0],
      ["首付款", 150_000],
      ["交付前", 0],
      ["增项", 0],
    ]);
  });

  it("扫描件客户可以下载，移除后不能；收款凭证客户始终看不到", async () => {
    const { projectId } = await acceptedProject(studio);
    const scan = await uploadVoucher(studio.admin.actor);
    const [plan] = await addContract(studio.admin.actor, projectId, { fileIds: [scan] });
    const voucher = await uploadVoucher(studio.admin.actor);
    await pay(studio.admin.actor, plan!.id, "100", { fileIds: [voucher] });
    expect(await download(scan)).toBeTruthy();
    await expectAppError(download(voucher), "not_found");
    for (const { actor } of [studio.customerB, studio.designerA, studio.designerB]) {
      for (const fileId of [scan, voucher]) {
        await expectAppError(createDownload(actor, fileId, { mode: "attachment", ip }), "not_found");
      }
    }
    expect((await financeOf(projectId)).records[0]!.vouchers).toMatchObject([{ fileId: voucher }]);
    await removeContractFile(studio.admin.actor, { projectId, fileId: scan }, ip);
    await expectAppError(download(scan), "not_found");
    const [file] = await getDb().select().from(files).where(eq(files.id, scan));
    expect(file!.deletedAt).not.toBeNull();
  });
});

describe("登记收款（R8-02）", () => {
  it("R8-T2 部分收款、多次收款、冲销后，已收、未收、逾期正确，历史完整", async () => {
    const { projectId } = await acceptedProject(studio);
    const admin = studio.admin.actor;
    const [first, second, third] = await addContract(admin, projectId);
    const summary = async () => {
      const { contract } = await financeOf(projectId);
      const { received, outstanding, overdue } = contract!;
      return [received, outstanding, overdue];
    };
    await pay(admin, first!.id, "1000.01");
    expect(await summary()).toEqual([100_001, 899_999, 299_999]);
    const wrong = await pay(admin, first!.id, "2999.99", { note: "回单尾号 8812" });
    expect(await summary()).toEqual([400_000, 600_000, 0]);
    await expectAppError(pay(admin, first!.id, "0.01"), "conflict", "已经收齐");
    await expectAppError(pay(admin, second!.id, "3000.51"), "conflict", "还剩");
    await reversePayment(admin, { recordId: wrong, reason: "金额录错" }, ip);
    expect(await summary()).toEqual([100_001, 899_999, 299_999]);
    await expectAppError(reversePayment(admin, { recordId: wrong, reason: "再来一次" }, ip), "conflict", "已经冲销过");
    await pay(admin, first!.id, "2999.99");
    await pay(admin, second!.id, "3000.50");
    await pay(admin, third!.id, "2999.50");
    expect(await summary()).toEqual([1_000_000, 0, 0]);

    const { records } = await financeOf(projectId);
    expect(records.map(({ amount, isReversed }) => [amount, isReversed])).toEqual([
      [100_001, false],
      [299_999, true],
      [-299_999, false],
      [299_999, false],
      [300_050, false],
      [299_950, false],
    ]);
    expect(records[2]).toMatchObject({ reversesId: wrong, note: "金额录错", recordedBy: "负责人" });
    await expectAppError(
      reversePayment(admin, { recordId: records[2]!.id, reason: "冲销冲销" }, ip),
      "conflict",
      "本身就是冲销",
    );
    expect((await actionsOf(projectId)).filter((action) => action.startsWith("payment."))).toEqual([
      "payment.recorded",
      "payment.recorded",
      "payment.reversed",
      "payment.recorded",
      "payment.recorded",
      "payment.recorded",
    ]);
  });

  it("收款记录在数据库里也不能改、不能删，直接写入超额或凑错的冲销会被拒绝", async () => {
    const { projectId } = await acceptedProject(studio);
    const [first] = await addContract(studio.admin.actor, projectId);
    const recordId = await pay(studio.admin.actor, first!.id, "100");
    const byId = eq(paymentRecords.id, recordId);
    await expect(getDb().update(paymentRecords).set({ amount: 1 }).where(byId)).rejects.toThrow();
    await expect(getDb().delete(paymentRecords).where(byId)).rejects.toThrow();
    const row = {
      planId: first!.id,
      receivedOn: "2026-01-06",
      payer: "甲",
      recordedBy: studio.admin.actor.userId,
    };
    await expect(getDb().insert(paymentRecords).values({ ...row, amount: 400_000 })).rejects.toThrow();
    await expect(getDb().insert(paymentRecords).values({ ...row, amount: -1, reversesId: recordId })).rejects.toThrow();
    await expect(getDb().insert(paymentRecords).values({ ...row, amount: -10_000 })).rejects.toThrow();
    expect((await financeOf(projectId)).contract!.received).toBe(10_000);
  });

  it("双击只登记一次；同时登记两笔时合计不会超过应收；日期不能在未来", async () => {
    const { projectId } = await acceptedProject(studio);
    const admin = studio.admin.actor;
    const [first, second] = await addContract(admin, projectId);
    const recordId = randomUUID();
    await Promise.all([1, 2, 3].map(() => pay(admin, first!.id, "100", { recordId })));
    expect((await financeOf(projectId)).records).toHaveLength(1);
    const results = await Promise.allSettled([1, 2, 3].map(() => pay(admin, second!.id, "2000")));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    await expectAppError(pay(admin, first!.id, "1", { receivedOn: "2099-01-01" }), "invalid_input", "不能晚于今天");
  });

  it("客户收到不含金额的通知，设计师不通知；到期和逾期各提醒管理员一次", async () => {
    const { projectId } = await acceptedProject(studio);
    const plans = await addContract(studio.admin.actor, projectId);
    await pay(studio.admin.actor, plans[0]!.id, "1234.56");
    const sent = await getDb().select().from(notifications).where(eq(notifications.type, "paymentRecorded"));
    expect(sent.map(({ recipientId }) => recipientId).sort()).toEqual(
      [studio.customerA.actor.userId, studio.admin.actor.userId].sort(),
    );
    const deliveries = await getDb()
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.template, "paymentRecorded"));
    expect(deliveries.length).toBeGreaterThan(0);
    expect(JSON.stringify([sent, deliveries])).not.toMatch(/1,?234/);

    await remindPayments();
    await remindPayments();
    const reminders = await getDb().select().from(notifications).where(eq(notifications.type, "paymentReminder"));
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({ recipientId: studio.admin.actor.userId });
    expect(reminders[0]!.body).toContain("已经逾期");
  });
});

describe("项目流转接入收款（R8-01、handoff 10.4）", () => {
  const move = async (projectId: string, to: "in_progress" | "completed", extra: Record<string, unknown> = {}) => {
    const { version, status } = await projectRow(projectId);
    return transitionProject(
      studio.admin.actor,
      { projectId, version, from: status, to, reason: "", settlementNote: "", ...extra },
      ip,
    );
  };

  it("首笔款收齐后开工不用写理由，没收齐时必须写", async () => {
    const { projectId } = await acceptedProject(studio, { start: false });
    const [first] = await addContract(studio.admin.actor, projectId);
    await pay(studio.admin.actor, first!.id, "3999.99");
    await expectAppError(move(projectId, "in_progress"), "conflict");
    await pay(studio.admin.actor, first!.id, "0.01");
    await move(projectId, "in_progress");
    expect((await projectRow(projectId)).status).toBe("in_progress");
  });

  it("结清后完结不用写款项说明，没结清时必须写", async () => {
    const [paid, unpaid] = [await approvedProject(), await approvedProject()];
    for (const project of [paid, unpaid]) {
      await project.approve();
      await moveProject(studio, project.projectId, "delivered");
    }
    await settle(studio.admin.actor, paid.projectId);
    await move(paid.projectId, "completed");
    await expectAppError(move(unpaid.projectId, "completed"), "conflict");
    await move(unpaid.projectId, "completed", { settlementNote: "尾款抵扣下一个项目" });
    // 说明只是记录，不等于结清：客户仍然不能下载
    await expectAppError(download(unpaid.finalId), "conflict", "结清");
    expect(await download(paid.finalId)).toBeTruthy();
    // 项目结束后合同不能再改，但还可以补登收款
    await expectAppError(addContract(studio.admin.actor, paid.projectId, { version: 1 }), "conflict", "已经结束");
    const [plan] = await addContract(studio.admin.actor, unpaid.projectId);
    await pay(studio.admin.actor, plan!.id, "1");
  });
});

describe("放行正式版（R8-04）", () => {
  it("R8-T3 确认并结清后客户立即可以下载，每次下载都有记录；冲销后再次锁定", async () => {
    const { projectId, deliverableId, finalId, approve } = await approvedProject();
    await expectAppError(download(finalId), "conflict");
    await approve();
    await expectAppError(download(finalId), "conflict", "款项结清后");
    const mine = async () =>
      (await getMyDeliverable(studio.customerA.actor, deliverableId)).versions[0]!.finalsOpen;
    expect(await mine()).toBe(false);
    const plans = await addContract(studio.admin.actor, projectId);
    await pay(studio.admin.actor, plans[0]!.id, "4000");
    await pay(studio.admin.actor, plans[1]!.id, "3000.50");
    await expectAppError(download(finalId), "conflict", "款项结清后");
    const last = await pay(studio.admin.actor, plans[2]!.id, "2999.50");
    expect(await mine()).toBe(true);
    expect(await download(finalId)).toBeTruthy();
    const { rows } = await getDb().execute<{ total: number }>(
      sql`select count(*)::int as total from download_logs where file_id = ${finalId} and user_id = ${studio.customerA.actor.userId}`,
    );
    expect(rows[0]!.total).toBe(1);
    await expectAppError(createDownload(studio.customerB.actor, finalId, { mode: "attachment", ip }), "not_found");
    await reversePayment(studio.admin.actor, { recordId: last, reason: "退票" }, ip);
    await expectAppError(download(finalId), "conflict", "款项结清后");
  });

  it("管理员写明理由后提前放行，只开放已确认的成果，可以收回，全程有审计", async () => {
    const { projectId, finalId, approve } = await approvedProject();
    const release = (until = "") =>
      releaseFinals(studio.admin.actor, finalReleaseSchema.parse({ projectId, reason: "长期合作客户", until }), ip);
    expect(finalReleaseSchema.safeParse({ projectId, reason: "", until: "" }).success).toBe(false);
    await release();
    await expectAppError(release(), "conflict", "已经放行");
    await expectAppError(download(finalId), "conflict");
    await approve();
    expect(await download(finalId)).toBeTruthy();
    await revokeRelease(studio.admin.actor, { projectId }, ip);
    await expectAppError(download(finalId), "conflict", "款项结清后");
    await expectAppError(release("2020-01-01"), "invalid_input", "不能早于今天");
    expect((await actionsOf(projectId)).filter((action) => action.includes("release"))).toEqual([
      "project.final_released",
      "project.release_revoked",
    ]);
    const { releases, isOpen } = await getFinalAccess(studio.admin.actor, projectId);
    expect(isOpen).toBe(false);
    expect(releases).toMatchObject([{ reason: "长期合作客户", isActive: false, releasedBy: "负责人" }]);
  });

  it("只提供最后确认的那一版；完结超过 12 个月后关闭，重新开放要写到哪天", async () => {
    const { projectId, finalId, approve } = await approvedProject();
    await approve();
    await settle(studio.admin.actor, projectId);
    await moveProject(studio, projectId, "delivered");
    await moveProject(studio, projectId, "completed", { settlementNote: "已结清" });
    expect(await download(finalId)).toBeTruthy();
    await getDb()
      .update(projects)
      .set({ statusChangedAt: sql`now() - interval '13 months'` })
      .where(eq(projects.id, projectId));
    await expectAppError(download(finalId), "conflict", "12 个月");
    const release = (until: string) =>
      releaseFinals(studio.admin.actor, finalReleaseSchema.parse({ projectId, reason: "客户来函", until }), ip);
    await expectAppError(release(""), "invalid_input", "开放到哪一天");
    await release("2099-01-01");
    expect(await download(finalId)).toBeTruthy();
    await getDb().update(finalReleases).set({ until: "2020-01-01" });
    await expectAppError(download(finalId), "conflict", "12 个月");
  });
});

describe("发票（R8-03）", () => {
  const profile = { title: "某某置业有限公司", taxNumber: "91330100ma2abcde1x", email: "Fapiao@Example.com" };
  const invoiceOf = (projectId: string, amount = "4000") =>
    invoiceSchema.parse({ projectId, title: profile.title, taxNumber: profile.taxNumber, amount });

  it("客户维护自己的开票信息，登记发票时带入", async () => {
    expect(await getMyInvoiceProfile(studio.customerA.actor)).toBeNull();
    await saveMyInvoiceProfile(studio.customerA.actor, invoiceProfileSchema.parse(profile), ip);
    const { projectId } = await acceptedProject(studio);
    expect((await financeOf(projectId)).invoiceProfile).toMatchObject({
      taxNumber: "91330100MA2ABCDE1X",
      email: "fapiao@example.com",
    });
    expect(await getMyInvoiceProfile(studio.customerB.actor)).toBeNull();
    await expectAppError(getMyInvoiceProfile(studio.designerA.actor), "not_found");
  });

  it("开具后客户能下载，作废后不能；合计不能超过合同金额", async () => {
    const { projectId } = await acceptedProject(studio);
    await expectAppError(createInvoice(studio.admin.actor, invoiceOf(projectId), ip), "conflict", "先登记合同");
    await addContract(studio.admin.actor, projectId);
    await createInvoice(studio.admin.actor, invoiceOf(projectId), ip);
    await expectAppError(createInvoice(studio.admin.actor, invoiceOf(projectId, "6000.01"), ip), "conflict", "还剩");
    const [invoice] = await getDb().select().from(invoices);
    const fileId = await uploadVoucher(studio.admin.actor);
    const issue = () =>
      issueInvoice(
        studio.admin.actor,
        invoiceIssueSchema.parse({ invoiceId: invoice!.id, number: "2611", issuedOn: "2026-01-08", fileIds: [fileId] }),
        ip,
      );
    await issue();
    await expectAppError(issue(), "conflict", "不能再这样操作");
    expect((await getMyProjectFinance(studio.customerA.actor, projectId))!.invoices).toMatchObject([
      { status: "issued", number: "2611", file: { fileId } },
    ]);
    expect(await download(fileId)).toBeTruthy();
    await voidInvoice(studio.admin.actor, { invoiceId: invoice!.id, reason: "抬头写错" }, ip);
    await expectAppError(download(fileId), "not_found");
    expect((await getMyProjectFinance(studio.customerA.actor, projectId))!.invoices).toEqual([]);
    await createInvoice(studio.admin.actor, invoiceOf(projectId, "10000"), ip);
  });

  it("修改合同时，金额不能小于已登记的发票；作废后可以", async () => {
    const { projectId } = await acceptedProject(studio);
    const admin = studio.admin.actor;
    await addContract(admin, projectId);
    await createInvoice(admin, invoiceOf(projectId, "9000"), ip);
    const reduce = (amount: string) =>
      saveContract(
        admin,
        contractInput(projectId, { version: 1, amount, plans: [{ ...threePlans[0], amount }] }),
        ip,
      );
    await expectAppError(reduce("8999.99"), "conflict", "先作废或红冲");
    expect((await financeOf(projectId)).contract!.amount).toBe(1_000_000);
    const [invoice] = await getDb().select().from(invoices);
    await voidInvoice(admin, { invoiceId: invoice!.id, reason: "合同减项" }, ip);
    await reduce("8999.99");
    expect((await financeOf(projectId)).contract!.amount).toBe(899_999);
  });
});

describe("收款列表和汇总", () => {
  it("待收、逾期、收齐分开，已终止的项目不计入，没登记合同的单独提示", async () => {
    const [a, b, c] = [await acceptedProject(studio), await acceptedProject(studio), await acceptedProject(studio)];
    const admin = studio.admin.actor;
    const [first] = await addContract(admin, a.projectId);
    await pay(admin, first!.id, "4000");
    await addContract(admin, b.projectId);
    await getDb().update(projects).set({ name: "钱塘江大桥" }).where(eq(projects.id, b.projectId));
    const list = (query: Record<string, string> = {}) => listPayments(admin, paymentListSchema.parse(query));
    expect((await list()).counts).toEqual({ open: 5, overdue: 1, settled: 1 });
    expect((await list({ state: "overdue" })).items).toMatchObject([{ projectName: "钱塘江大桥", isOverdue: true }]);
    expect((await list({ q: "钱塘江" })).counts).toEqual({ open: 3, overdue: 1, settled: 0 });
    expect(await getReceivables(admin)).toEqual({
      contracted: 2_000_000,
      received: 400_000,
      outstanding: 1_600_000,
      overdue: 400_000,
      overdueCount: 1,
      missingContracts: 1,
    });
    await moveProject(studio, b.projectId, "terminated", { reason: "业主停建", settlementNote: "首笔款不收" });
    await moveProject(studio, c.projectId, "terminated", { reason: "业主停建", settlementNote: "无" });
    expect(await getReceivables(admin)).toMatchObject({ outstanding: 600_000, overdue: 0, missingContracts: 0 });
  });

  it("越权：设计师和客户不能登记、查看工作室的收款；客户只看得到自己的，且不含内部内容", async () => {
    const { projectId } = await acceptedProject(studio);
    const [first] = await addContract(studio.admin.actor, projectId);
    const recordId = await pay(studio.admin.actor, first!.id, "10", { note: "内部备注" });
    const payment = paymentSchema.parse({
      planId: first!.id,
      amount: "1",
      receivedOn: "2026-01-06",
      payer: "甲",
      recordId: randomUUID(),
    });
    for (const { actor } of [studio.designerA, studio.designerB, studio.customerA, studio.customerB]) {
      const calls = [
        () => getProjectFinance(actor, projectId),
        () => getReceivables(actor),
        () => listPayments(actor, paymentListSchema.parse({})),
        () => getFinalAccess(actor, projectId),
        () => saveContract(actor, contractInput(projectId, { version: 1 }), ip),
        () => recordPayment(actor, payment, ip),
        () => reversePayment(actor, { recordId, reason: "x" }, ip),
        () => releaseFinals(actor, { projectId, reason: "x", until: null }, ip),
        () => revokeRelease(actor, { projectId }, ip),
      ];
      for (const call of calls) await expectAppError(call(), "not_found");
    }
    for (const { actor } of [studio.designerA, studio.customerB]) {
      await expectAppError(getMyProjectFinance(actor, projectId), "not_found");
    }
    const mine = await getMyProjectFinance(studio.customerA.actor, projectId);
    expect(mine).toMatchObject({ received: 1_000, outstanding: 999_000 });
    expect(JSON.stringify(mine)).not.toMatch(/内部备注|负责人/);
    expect(await plansOf(projectId)).toHaveLength(3);
  });
});
