import { randomUUID } from "node:crypto";
import { and, count, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { inquiryLimits } from "@/config/limits";
import { inquiryWorkflow } from "@/config/workflow";
import {
  auditLogs,
  files,
  inquiries,
  inquiryAttachments,
  inquiryFollowUps,
  notificationDeliveries,
  notifications,
  statusHistory,
  users,
} from "@/db/schema";
import {
  cleanUpFiles,
  completeUpload,
  createDownload,
  getFileStates,
  processFile,
  removeUpload,
  renewUpload,
  type Uploader,
} from "@/modules/file";
import {
  addFollowUp,
  assignInquiry,
  attachmentUploadSchema,
  claimInquiries,
  createAttachmentUpload,
  createInquiryForCustomer,
  followUpSchema,
  getInquiry,
  getInquiryBoard,
  getMyInquiry,
  inquiryListSchema,
  inquiryUpdateSchema,
  listInquiries,
  listMyInquiries,
  permitHolderOf,
  readPermit,
  remindInquiries,
  removeAttachment,
  sendWorksStatement,
  staffInquirySchema,
  submissionSchema,
  submitInquiry,
  supplementInquiry,
  transitionInquiry,
  transitionSchema,
  updateInquiry,
  releaseAttachment,
  type InquiryStatus,
} from "@/modules/inquiry";
import { deliverNotification } from "@/modules/notification";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { uploadWith } from "../support/cos";
import { createStudio, resetDatabase } from "../support/factory";
import { inquiryInput, inquiryRow, moveTo, saveSetting, submit, uniqueIp } from "../support/inquiries";
import { cosServer, expectAppError, mailServer, startMail } from "../support/integration";
import { photo } from "../support/samples";

const ip = "203.0.113.10";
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

/** 与移除接口相同的写法。 */
const withdrawUpload = (uploader: Uploader, fileId: string) =>
  removeUpload(uploader, fileId, releaseAttachment);

const total = async () => (await getDb().select({ value: count() }).from(inquiries))[0]!.value;
const list = (query: Record<string, unknown> = {}) => inquiryListSchema.parse(query);
const deliveriesOf = (template: string) =>
  getDb()
    .select()
    .from(notificationDeliveries)
    .where(sql`${notificationDeliveries.template} = ${template}`);
const inboxOf = async (userId: string) =>
  getDb().select().from(notifications).where(eq(notifications.recipientId, userId));

describe("提交需求（R6-01、R6-04、R6-05）", () => {
  it("未登录也能提交：存下全部内容，写状态历史，通知管理员、企业微信群和客户邮箱", async () => {
    const { id, number } = await submit({ email: " Visitor@Example.com " });
    expect(number).toMatch(/^XD\d{8}001$/);
    expect(await inquiryRow(id)).toMatchObject({
      status: "new",
      customerId: null,
      email: "visitor@example.com",
      city: "杭州",
      height: "unknown",
      area: null,
      budgetRange: "undecided",
      sourcePage: "/works",
      version: 1,
    });
    const history = await getDb().select().from(statusHistory).where(eq(statusHistory.objectId, id));
    expect(history).toMatchObject([{ fromStatus: null, toStatus: "new", actorId: null }]);

    const [notice] = await inboxOf(studio.admin.actor.userId);
    expect(notice).toMatchObject({ title: `新询单 ${number}`, href: `/admin/inquiries/${id}` });
    expect(await inboxOf(studio.designerA.actor.userId)).toEqual([]);
    const deliveries = await deliveriesOf("inquirySubmitted");
    expect(deliveries.map(({ channel }) => channel).sort()).toEqual(["email", "wecom"]);
    // 群消息和站内通知都不带联系方式和项目名称（handoff 15.3）
    expect(JSON.stringify([notice, deliveries.find(({ channel }) => channel === "wecom")])).not.toMatch(
      /13800138000|visitor@|某某大桥/,
    );
  });

  it("回执只写编号和下一步，不写任何项目内容", async () => {
    const { number } = await submit();
    const [mail] = (await deliveriesOf("inquirySubmitted")).filter(({ channel }) => channel === "email");
    await deliverNotification(mail!.id, { isLastAttempt: true });
    const { text } = mailServer.latest("visitor@example.com")!;
    expect(text).toContain(number);
    expect(text).toContain("1 个工作日内联系您");
    expect(text).toContain("/login");
    expect(text).not.toMatch(/杭州|桥梁|大桥|拱肋|13800138000|李工/);
  });

  it("R6-T4 双击、刷新重复提交只产生一条询单", async () => {
    const input = submissionSchema.parse(inquiryInput());
    const results = await Promise.all(
      Array.from({ length: 6 }, () => submitInquiry(null, input, ip)),
    );
    expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
    // 刷新页面后草稿还在、提交编号换了，内容相同仍算重复
    await submitInquiry(null, { ...input, submissionKey: randomUUID() }, ip);
    expect(await total()).toBe(1);
    expect(await deliveriesOf("inquirySubmitted")).toHaveLength(2);
  });

  it("改过内容再提交是新的一条，即使提交编号没变", async () => {
    const input = submissionSchema.parse(inquiryInput());
    await submitInquiry(null, input, ip);
    await submitInquiry(null, { ...input, description: "补充：还有两座人行桥。" }, ip);
    expect(await total()).toBe(2);
  });

  it("超过时间窗口后，相同内容可以再次提交", async () => {
    const input = submissionSchema.parse(inquiryInput());
    await submitInquiry(null, input, ip);
    await getDb().update(inquiries).set({ createdAt: sql`now() - interval '31 minutes'` });
    await submitInquiry(null, { ...input, submissionKey: randomUUID() }, ip);
    expect(await total()).toBe(2);
  });

  it.each([
    ["隐藏字段被填写", { website: "https://spam.example" }],
    ["打开页面就提交", { elapsedMs: 200 }],
    ["没有带用时", { elapsedMs: undefined }],
  ])("%s 时拒绝，不写入数据", async (_name, overrides) => {
    const warn = vi.spyOn(getLogger(), "warn");
    await expectAppError(submit(overrides), "invalid_input", "请过几秒");
    expect(await total()).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ alert: "inquiry_spam_blocked" }), expect.any(String));
  });

  it("R6-T5 同一邮箱、同一 IP 大量提交触发限流，超出的不留数据", async () => {
    for (let index = 0; index < inquiryLimits.perEmailPerDay; index += 1) await submit();
    await expectAppError(submit(), "rate_limited", "提交次数过多");
    expect(await total()).toBe(inquiryLimits.perEmailPerDay);

    const same = "198.51.100.254";
    for (let index = 0; index < inquiryLimits.perIpPerHour; index += 1) {
      await submit({ email: `v${index}@example.com` }, { ip: same });
    }
    await expectAppError(submit({ email: "other@example.com" }, { ip: same }), "rate_limited");
    expect(await total()).toBe(inquiryLimits.perEmailPerDay + inquiryLimits.perIpPerHour);
  });

  it("R6-T5 打开“须先验证邮箱”后立即生效，登录的客户仍可提交", async () => {
    const input = submissionSchema.parse(inquiryInput());
    await saveSetting("features", "inquiryRequiresVerifiedEmail", true);
    expect(await submitInquiry(null, input, ip)).toEqual({ state: "verify_email" });
    expect(await total()).toBe(0);
    expect(await submitInquiry(studio.customerA.actor, input, ip)).toMatchObject({ state: "submitted" });
    await saveSetting("features", "inquiryRequiresVerifiedEmail", false);
    expect(await submitInquiry(null, { ...input, city: "宁波" }, ip)).toMatchObject({ state: "submitted" });
  });

  it("员工账号不能走客户表单", async () => {
    for (const { actor } of [studio.admin, studio.designerA]) {
      await expectAppError(submit({}, { actor }), "conflict", "后台");
    }
  });

  it("没有勾选同意、缺必填项时不通过", () => {
    const issues = (overrides: Record<string, unknown>) =>
      submissionSchema.safeParse(inquiryInput(overrides)).error?.issues.map(({ message }) => message);
    expect(issues({ consent: false })).toEqual(["请先阅读并勾选同意"]);
    expect(issues({ services: [] })).toEqual(["请至少选择一项服务"]);
    expect(issues({ city: " " })).toEqual(["请填写所在城市"]);
    expect(issues({ phone: "123" })?.[0]).toContain("正确的电话");
    expect(issues({ projectName: "", height: "", budgetRange: "", description: "" })).toBeUndefined();
  });

  it("设置了通知接收人时只通知他们；填的不是员工邮箱时仍通知全部管理员", async () => {
    await saveSetting("notification", "recipientEmails", ["designer-a@example.com"]);
    await submit();
    expect(await inboxOf(studio.designerA.actor.userId)).toHaveLength(1);
    expect(await inboxOf(studio.admin.actor.userId)).toHaveLength(0);
    await saveSetting("notification", "recipientEmails", ["nobody@example.com"]);
    await submit();
    expect(await inboxOf(studio.admin.actor.userId)).toHaveLength(1);
  });
});

describe("归并到账号（R6-T6）", () => {
  it("同一邮箱登录后可见两条，换其他邮箱登录不可见", async () => {
    const first = await submit({ email: "customer-a@example.com" });
    const second = await submit({ email: "Customer-A@example.com" });
    const mine = await listMyInquiries(studio.customerA.actor, 1);
    expect(mine.items.map(({ id }) => id).sort()).toEqual([first.id, second.id].sort());
    expect((await listMyInquiries(studio.customerB.actor, 1)).items).toEqual([]);
    await expectAppError(getMyInquiry(studio.customerB.actor, first.id), "not_found");
    expect((await inquiryRow(first.id)).customerId).toBe(studio.customerA.actor.userId);
  });

  it("已有归属的询单不会被别人归并：登录客户填了别人的邮箱，仍归自己", async () => {
    const { id } = await submit({ email: "customer-b@example.com" }, { actor: studio.customerA.actor });
    await claimInquiries(studio.customerB.actor);
    expect((await listMyInquiries(studio.customerB.actor, 1)).items).toEqual([]);
    expect((await getMyInquiry(studio.customerA.actor, id)).id).toBe(id);
  });

  it("员工账号不会归并询单", async () => {
    const { id } = await submit({ email: "admin@example.com" });
    await claimInquiries(studio.admin.actor);
    expect((await inquiryRow(id)).customerId).toBeNull();
  });
});

describe("附件（R6-03、R6-T3）", () => {
  const request = (inquiryId: string, body: Buffer, name = "现场.jpg", category = "site_photo") =>
    attachmentUploadSchema.parse({ inquiryId, category, name, size: body.length, modifiedAt: 1_700_000_000_000 });

  async function uploadAs(uploader: Parameters<typeof createAttachmentUpload>[0], inquiryId: string, name?: string) {
    const body = await photo();
    const ticket = await createAttachmentUpload(uploader, request(inquiryId, body, name));
    await uploadWith(ticket, body);
    await completeUpload(uploader, ticket.fileId);
    await processFile(ticket.fileId);
    return ticket.fileId;
  }

  it("未登录凭许可上传，员工和归并后的客户都能看到并下载，许可本身不能下载", async () => {
    const { id, permit } = await submit({ email: "customer-a@example.com" });
    const holder = (await permitHolderOf(permit))!;
    const fileId = await uploadAs(holder, id);
    expect(await getFileStates(holder, [fileId])).toMatchObject([{ status: "available" }]);
    expect((await getInquiry(studio.admin.actor, id)).attachments).toMatchObject([
      { fileId, name: "现场.jpg", category: "site_photo", status: "available" },
    ]);
    await expectAppError(createDownload(studio.customerA.actor, fileId, { mode: "attachment", ip }), "not_found");
    expect((await getMyInquiry(studio.customerA.actor, id)).attachments).toHaveLength(1);
    await expect(createDownload(studio.customerA.actor, fileId, { mode: "attachment", ip })).resolves.toBeTruthy();
    await expectAppError(createDownload(studio.customerB.actor, fileId, { mode: "attachment", ip }), "not_found");
  });

  it("上传到一半关闭页面：询单仍在，凭同一许可重选同一文件接着传，不重复登记", async () => {
    const { id, permit } = await submit();
    const body = await photo();
    const holder = (await permitHolderOf(permit))!;
    const first = await createAttachmentUpload(holder, request(id, body));
    // 关闭页面后再次打开链接
    const again = await createAttachmentUpload((await permitHolderOf(permit))!, request(id, body, "现场.jpg", "drawing"));
    expect(again.fileId).toBe(first.fileId);
    expect(await getDb().select().from(inquiryAttachments)).toMatchObject([{ category: "drawing" }]);
    // 还没传完的不显示给员工
    expect((await getInquiry(studio.admin.actor, id)).attachments).toEqual([]);
    expect((await inquiryRow(id)).status).toBe("new");
  });

  it("许可只对自己的询单有效，伪造、改动和过期的都无效", async () => {
    const one = await submit();
    const two = await submit();
    const holder = (await permitHolderOf(one.permit))!;
    const body = await photo();
    await expectAppError(createAttachmentUpload(holder, request(two.id, body)), "not_found");
    const signature = one.permit.split(".")[1];
    for (const forged of [undefined, "", "abc", `${two.id}.${signature}`, `${one.permit}x`, `${one.id}.${"A".repeat(43)}`]) {
      expect(await readPermit(forged)).toBeNull();
    }
    const other = await createAttachmentUpload((await permitHolderOf(two.permit))!, request(two.id, body));
    for (const attempt of [renewUpload, completeUpload, withdrawUpload]) {
      await expectAppError(attempt(holder, other.fileId), "not_found");
    }
    expect(await getFileStates(holder, [other.fileId])).toEqual([]);

    await getDb().update(inquiries).set({ createdAt: sql`now() - interval '24 hours 1 minute'` }).where(eq(inquiries.id, one.id));
    expect(await readPermit(one.permit)).toBeNull();
    expect(await readPermit(two.permit)).not.toBeNull();
  });

  it("许可动不了客户登录后上传的文件", async () => {
    const { id, permit } = await submit({ email: "customer-a@example.com" });
    await claimInquiries(studio.customerA.actor);
    const fileId = await uploadAs(studio.customerA.actor, id);
    await expectAppError(withdrawUpload((await permitHolderOf(permit))!, fileId), "not_found");
  });

  it("客户只能给自己的询单上传；设计师只能给自己负责的上传", async () => {
    const { id } = await submit({ email: "customer-a@example.com" });
    await claimInquiries(studio.customerA.actor);
    const body = await photo();
    for (const { actor } of [studio.customerB, studio.designerA]) {
      await expectAppError(createAttachmentUpload(actor, request(id, body)), "not_found");
    }
    await moveTo(studio.admin.actor, id, "evaluating", { assigneeId: studio.designerA.actor.userId });
    await expect(uploadAs(studio.designerA.actor, id)).resolves.toBeTruthy();
    await expectAppError(createAttachmentUpload(studio.designerB.actor, request(id, body)), "not_found");
  });

  it("一条询单最多 20 个附件，不同的人上传的一起算", async () => {
    const { id, permit } = await submit({ email: "customer-a@example.com" });
    await claimInquiries(studio.customerA.actor);
    const holder = (await permitHolderOf(permit))!;
    const body = await photo();
    await Promise.all(
      Array.from({ length: 19 }, (_, index) => createAttachmentUpload(holder, request(id, body, `${index}.jpg`))),
    );
    await createAttachmentUpload(studio.customerA.actor, request(id, body, "最后一张.jpg"));
    await expectAppError(createAttachmentUpload(holder, request(id, body, "多余.jpg")), "invalid_input", "20 个");
  });

  it("已结束的询单不能再加附件", async () => {
    const { id, permit } = await submit();
    await moveTo(studio.admin.actor, id, "invalid", { reason: "spam" });
    await expectAppError(
      createAttachmentUpload((await permitHolderOf(permit))!, request(id, await photo())),
      "conflict",
      "已经结束",
    );
  });

  it("移除附件后登记一并删除，保留期过后能彻底清理；正在使用的不会被清理", async () => {
    const { id, permit } = await submit();
    const holder = (await permitHolderOf(permit))!;
    const kept = await uploadAs(holder, id, "保留.jpg");
    const removed = await uploadAs(holder, id, "传错了.jpg");
    const byAdmin = await uploadAs(holder, id, "管理员移除.jpg");
    await withdrawUpload(holder, removed);
    await expectAppError(
      removeAttachment(studio.designerA.actor, { inquiryId: id, fileId: byAdmin }, ip),
      "not_found",
    );
    await removeAttachment(studio.admin.actor, { inquiryId: id, fileId: byAdmin }, ip);
    expect((await getInquiry(studio.admin.actor, id)).attachments.map(({ fileId }) => fileId)).toEqual([kept]);
    await getDb().update(files).set({ createdAt: sql`now() - interval '60 days'` });
    await getDb().update(files).set({ deletedAt: sql`now() - interval '31 days'` }).where(sql`${files.deletedAt} is not null`);
    const report = await cleanUpFiles("expired");
    expect(report.found.map(({ fileId }) => fileId).sort()).toEqual([removed, byAdmin].sort());
    expect(await getDb().select({ id: files.id }).from(files)).toEqual([{ id: kept }]);
  });

  it("上传超过 24 小时，或询单已结束后，上传人不能再撤回", async () => {
    const { id, permit } = await submit();
    const holder = (await permitHolderOf(permit))!;
    const [older, newer] = [await uploadAs(holder, id, "早.jpg"), await uploadAs(holder, id, "晚.jpg")];
    await getDb()
      .update(inquiryAttachments)
      .set({ createdAt: sql`now() - interval '25 hours'` })
      .where(eq(inquiryAttachments.fileId, older));
    await expectAppError(withdrawUpload(holder, older), "not_found");
    await moveTo(studio.admin.actor, id, "invalid", { reason: "spam" });
    await expectAppError(withdrawUpload(holder, newer), "not_found");
    expect((await getInquiry(studio.admin.actor, id)).attachments).toHaveLength(2);
  });

  it("超过 24 小时没传完的附件会被清理，登记随之删除", async () => {
    const { id, permit } = await submit();
    await createAttachmentUpload((await permitHolderOf(permit))!, request(id, await photo()));
    await getDb().update(files).set({ createdAt: sql`now() - interval '25 hours'` });
    expect(await cleanUpFiles("unfinished")).toMatchObject({ deleted: 1 });
    expect(await getDb().select().from(inquiryAttachments)).toEqual([]);
  });
});

describe("状态流转（R6-T7）", () => {
  const statuses = Object.keys(inquiryWorkflow) as InquiryStatus[];
  const allowedForAdmin = new Set([
    "new:evaluating", "new:invalid", "evaluating:awaiting_info", "evaluating:closed",
    "awaiting_info:evaluating", "awaiting_info:closed", "quoted:evaluating", "quoted:closed",
    "closed:evaluating", "invalid:evaluating",
  ]);
  const reasonFor = (from: string, to: string) =>
    to === "closed" ? "price" : to === "invalid" ? "spam" : from === "closed" || from === "invalid" ? "customer_returned" : "";

  /** 直接把询单放到某个状态，专供测试；业务代码没有这样的入口。 */
  async function placeAt(id: string, status: InquiryStatus) {
    await getDb()
      .update(inquiries)
      .set({
        status,
        assigneeId: studio.designerA.actor.userId,
        missingInfo: status === "awaiting_info" ? "立面图" : null,
        closeReason: status === "closed" ? "price" : status === "invalid" ? "spam" : null,
      })
      .where(eq(inquiries.id, id));
  }
  const historyCount = async (id: string) =>
    (await getDb().select({ value: count() }).from(statusHistory).where(eq(statusHistory.objectId, id)))[0]!.value;

  const attempt = async (actor: typeof studio.admin.actor, id: string, from: InquiryStatus, to: InquiryStatus) => {
    const { version } = await inquiryRow(id);
    return transitionInquiry(
      actor,
      transitionSchema.parse({
        inquiryId: id, version, from, to,
        assigneeId: studio.designerA.actor.userId,
        missingInfo: "立面图",
        reason: reasonFor(from, to),
      }),
    );
  };

  it("全部 49 种组合逐一尝试：不允许的都被拒绝，状态和历史不变；允许的写入历史", async () => {
    const { id } = await submit();
    const rejected: string[] = [];
    for (const from of statuses) {
      for (const to of statuses) {
        await placeAt(id, from);
        const before = await historyCount(id);
        const key = `${from}:${to}`;
        if (allowedForAdmin.has(key)) {
          await attempt(studio.admin.actor, id, from, to);
          expect((await inquiryRow(id)).status, key).toBe(to);
          expect(await historyCount(id), key).toBe(before + 1);
        } else {
          await expectAppError(attempt(studio.admin.actor, id, from, to), "conflict");
          expect((await inquiryRow(id)).status, key).toBe(from);
          expect(await historyCount(id), key).toBe(before);
          rejected.push(key);
        }
      }
    }
    expect(rejected).toHaveLength(39);
  });

  it("不是负责人的设计师只能做新询单和待补充的流转，重新打开只有管理员可以", async () => {
    const { id } = await submit();
    const { actor: owner } = studio.designerA;
    const { actor: other } = studio.designerB;
    for (const [from, to] of [["evaluating", "awaiting_info"], ["evaluating", "closed"], ["awaiting_info", "closed"]] as const) {
      await placeAt(id, from);
      await expectAppError(attempt(other, id, from, to), "conflict");
      await attempt(owner, id, from, to);
    }
    for (const from of ["closed", "invalid", "quoted"] as const) {
      await placeAt(id, from);
      await expectAppError(attempt(owner, id, from, "evaluating"), "conflict");
    }
    for (const [from, to] of [["new", "evaluating"], ["new", "invalid"], ["awaiting_info", "evaluating"]] as const) {
      await placeAt(id, from);
      await attempt(other, id, from, to);
    }
  });

  it("客户不能直接变更状态", async () => {
    const { id } = await submit({}, { actor: studio.customerA.actor });
    await placeAt(id, "awaiting_info");
    await expectAppError(attempt(studio.customerA.actor, id, "awaiting_info", "closed"), "not_found");
    await expectAppError(attempt(studio.customerA.actor, id, "awaiting_info", "evaluating"), "not_found");
  });

  it("缺负责人、缺原因、缺所缺内容时不通过", () => {
    const base = { inquiryId: randomUUID(), version: 1 };
    const paths = (input: Record<string, unknown>) =>
      transitionSchema.safeParse({ ...base, ...input }).error?.issues.map(({ path }) => path[0]);
    expect(paths({ from: "new", to: "evaluating" })).toEqual(["assigneeId"]);
    expect(paths({ from: "evaluating", to: "awaiting_info", missingInfo: " " })).toEqual(["missingInfo"]);
    expect(paths({ from: "evaluating", to: "closed" })).toEqual(["reason"]);
    expect(paths({ from: "evaluating", to: "closed", reason: "spam" })).toEqual(["reason"]);
    expect(paths({ from: "evaluating", to: "closed", reason: "other" })).toEqual(["note"]);
    expect(paths({ from: "closed", to: "evaluating" })).toEqual(["reason"]);
    expect(paths({ from: "closed", to: "evaluating", reason: "other", note: "客户来电" })).toBeUndefined();
  });

  it("负责人必须是正常状态的员工", async () => {
    const { id } = await submit();
    await expectAppError(
      moveTo(studio.admin.actor, id, "evaluating", { assigneeId: studio.customerA.actor.userId }),
      "invalid_input",
    );
    await getDb().update(users).set({ disabledAt: new Date() }).where(eq(users.id, studio.designerA.actor.userId));
    await expectAppError(
      moveTo(studio.admin.actor, id, "evaluating", { assigneeId: studio.designerA.actor.userId }),
      "invalid_input",
    );
  });

  it("完整走一遍：分派、待补充、客户补充、关闭、重新打开，历史连续且写明原因和操作人", async () => {
    const { admin, designerA, customerA } = studio;
    const { id, number } = await submit({ email: "customer-a@example.com" });
    await moveTo(admin.actor, id, "evaluating", { assigneeId: designerA.actor.userId });
    expect(await inboxOf(designerA.actor.userId)).toMatchObject([{ title: `询单 ${number} 交给您负责` }]);

    await moveTo(designerA.actor, id, "awaiting_info", { missingInfo: "请补充立面图" });
    // 邮箱没验证过，邮件里不写所缺内容
    expect(await deliveriesOf("inquiryNeedsInfo")).toMatchObject([
      { recipient: "customer-a@example.com", params: { number, summary: "需要补充的内容，请登录后查看。" } },
    ]);
    const { awaiting } = await listMyInquiries(customerA.actor, 1);
    expect(awaiting.map((item) => item.id)).toEqual([id]);
    expect((await getMyInquiry(customerA.actor, id)).missingInfo).toBe("请补充立面图");
    await expectAppError(supplementInquiry(customerA.actor, { inquiryId: id, message: "" }), "invalid_input");
    await expectAppError(supplementInquiry(studio.customerB.actor, { inquiryId: id, message: "我来" }), "not_found");
    await supplementInquiry(customerA.actor, { inquiryId: id, message: "已发到群里" });
    await expectAppError(supplementInquiry(customerA.actor, { inquiryId: id, message: "再来" }), "conflict");
    expect((await inboxOf(designerA.actor.userId)).map(({ title }) => title)).toContain(`询单 ${number} 客户已补充资料`);

    await moveTo(designerA.actor, id, "closed", { reason: "other", note: "客户资金未到位" });
    await moveTo(admin.actor, id, "evaluating", { reason: "customer_returned" });
    expect(await inquiryRow(id)).toMatchObject({ status: "evaluating", closeReason: null, missingInfo: null });
    const { history } = await getInquiry(admin.actor, id);
    expect(history.map(({ from, to, reason, actor }) => [from, to, reason, actor])).toEqual([
      [null, "new", null, null],
      ["new", "evaluating", null, "负责人"],
      ["evaluating", "awaiting_info", "请补充立面图", "设计师甲"],
      ["awaiting_info", "evaluating", "客户补充：已发到群里", "客户甲"],
      ["evaluating", "closed", "其他：客户资金未到位", "设计师甲"],
      ["closed", "evaluating", "客户重新联系", "负责人"],
    ]);
    // 客户看不到内部的原因和操作人
    expect(JSON.stringify(await getMyInquiry(customerA.actor, id))).not.toMatch(/资金|设计师甲|负责人/);
  });

  it("已归并的客户收到的待补充通知带所缺内容，且有站内通知", async () => {
    const { id } = await submit({}, { actor: studio.customerA.actor });
    await moveTo(studio.admin.actor, id, "evaluating", { assigneeId: studio.admin.actor.userId });
    await moveTo(studio.admin.actor, id, "awaiting_info", { missingInfo: "请补充立面图" });
    expect(await inboxOf(studio.customerA.actor.userId)).toMatchObject([
      { body: "请补充立面图", href: `/portal/inquiries/${id}` },
    ]);
  });
});

describe("两人同时编辑（R6-T8）", () => {
  const edit = async (id: string, overrides: Record<string, unknown>) => {
    const { version } = await inquiryRow(id);
    return inquiryUpdateSchema.parse({ ...inquiryInput({ contactName: "李工" }), inquiryId: id, version, ...overrides });
  };

  it("后保存者收到冲突提示，先保存的内容没有被覆盖", async () => {
    const { id } = await submit();
    const mine = await edit(id, { city: "宁波" });
    const theirs = await edit(id, { city: "绍兴", services: ["modeling"] });
    await updateInquiry(studio.admin.actor, mine, ip);
    await expectAppError(updateInquiry(studio.admin.actor, theirs, ip), "conflict", "刚被其他人改过");
    const saved = await getInquiry(studio.admin.actor, id);
    expect(saved).toMatchObject({ city: "宁波", version: 2, services: ["concept_rendering", "construction_drawing"] });
  });

  it("真正同时到达的两次保存只有一次成功", async () => {
    const { id } = await submit();
    const inputs = await Promise.all([edit(id, { city: "宁波" }), edit(id, { city: "绍兴" })]);
    const results = await Promise.allSettled(inputs.map((input) => updateInquiry(studio.admin.actor, input, ip)));
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await inquiryRow(id)).version).toBe(2);
  });

  it("状态变更、换负责人同样比对版本号", async () => {
    const { id } = await submit();
    const { version } = await inquiryRow(id);
    await updateInquiry(studio.admin.actor, await edit(id, { city: "宁波" }), ip);
    const stale = transitionSchema.parse({ inquiryId: id, version, from: "new", to: "invalid", reason: "spam" });
    await expectAppError(transitionInquiry(studio.admin.actor, stale), "conflict", "刚被其他人改过");
    await moveTo(studio.admin.actor, id, "evaluating", { assigneeId: studio.designerA.actor.userId });
    await expectAppError(
      assignInquiry(studio.admin.actor, { inquiryId: id, version, assigneeId: studio.designerB.actor.userId }, ip),
      "conflict",
    );
  });

  it("修改写入审计，联系方式遮盖", async () => {
    const { id } = await submit();
    await updateInquiry(studio.admin.actor, await edit(id, { phone: "13900139000", city: "宁波" }), ip);
    const [entry] = await getDb().select().from(auditLogs).where(eq(auditLogs.action, "inquiry.updated"));
    expect(entry).toMatchObject({ objectId: id, changes: { city: { from: "杭州", to: "宁波" } } });
    expect(JSON.stringify(entry)).not.toMatch(/13900139000|13800138000/);
  });
});

describe("后台查询与权限（E7）", () => {
  it("客户不能使用后台的任何查询和操作", async () => {
    const { actor } = studio.customerA;
    const { id } = await submit({}, { actor });
    const update = inquiryUpdateSchema.parse({ ...inquiryInput(), inquiryId: id, version: 1 });
    const followUp = followUpSchema.parse({ inquiryId: id, method: "phone", content: "x" });
    const entry = staffInquirySchema.parse(inquiryInput());
    for (const call of [
      () => listInquiries(actor, list()),
      () => getInquiry(actor, id),
      () => getInquiryBoard(actor),
      () => updateInquiry(actor, update, ip),
      () => addFollowUp(actor, followUp),
      () => sendWorksStatement(actor, id, ip),
      () => assignInquiry(actor, { inquiryId: id, version: 1, assigneeId: actor.userId }, ip),
      () => createInquiryForCustomer(actor, entry, ip),
    ]) {
      await expectAppError(call(), "not_found");
    }
  });

  it("设计师能看全部询单，但只看得到自己负责的联系方式，也不能靠搜索试出来", async () => {
    const { actor } = studio.designerA;
    const { id } = await submit();
    expect(await getInquiry(actor, id)).toMatchObject({ phone: null, email: null, contactVisible: false, canHandle: false });
    expect((await listInquiries(actor, list({ q: "13800138" }))).total).toBe(0);
    expect((await listInquiries(actor, list({ q: "大桥" }))).total).toBe(1);
    expect((await listInquiries(studio.admin.actor, list({ q: "13800138" }))).total).toBe(1);
    await expectAppError(addFollowUp(actor, followUpSchema.parse({ inquiryId: id, method: "phone", content: "x" })), "not_found");

    await moveTo(actor, id, "evaluating", { assigneeId: actor.userId });
    expect(await getInquiry(actor, id)).toMatchObject({ phone: "13800138000", contactVisible: true, canHandle: true });
    expect((await listInquiries(actor, list({ q: "13800138" }))).total).toBe(1);
    expect(await getInquiry(studio.designerB.actor, id)).toMatchObject({ phone: null, email: null });
  });

  it("筛选、搜索、分页和各状态数量", async () => {
    const { actor: admin } = studio.admin;
    const one = await submit({ city: "苏州", buildingType: "hotel", services: ["modeling"], projectName: "100%_酒店" });
    await submit({ city: "无锡" });
    await moveTo(admin, one.id, "evaluating", { assigneeId: studio.designerA.actor.userId });
    const idsOf = async (query: Record<string, unknown>, actor = admin) =>
      (await listInquiries(actor, list(query))).items.map(({ id }) => id);
    for (const query of [
      { status: "evaluating" }, { building: "hotel" }, { service: "modeling" }, { q: "苏州" }, { q: one.number },
      { q: "100%_" }, { assignee: studio.designerA.actor.userId },
    ]) {
      expect(await idsOf(query), JSON.stringify(query)).toEqual([one.id]);
    }
    expect(await idsOf({ assignee: "mine" }, studio.designerA.actor)).toEqual([one.id]);
    expect(await idsOf({ assignee: "none" })).toHaveLength(1);
    expect(await idsOf({ q: "不存在" })).toEqual([]);
    expect(await idsOf({ status: "乱写", page: "-1" })).toHaveLength(2);
    expect(await listInquiries(admin, list({ status: "new" }))).toMatchObject({
      total: 2,
      pageCount: 1,
      counts: { new: 1, evaluating: 1, closed: 0 },
    });
  });

  it("已删除的询单谁都看不到", async () => {
    const { id, permit } = await submit({}, { actor: studio.customerA.actor });
    await getDb().update(inquiries).set({ deletedAt: new Date() }).where(eq(inquiries.id, id));
    await expectAppError(getInquiry(studio.admin.actor, id), "not_found");
    await expectAppError(getMyInquiry(studio.customerA.actor, id), "not_found");
    expect(await readPermit(permit)).toBeNull();
  });

  it("代客户录入：没有邮箱也能录，按需发回执，记录录入人", async () => {
    const { actor } = studio.admin;
    const base = { ...inquiryInput(), email: "" };
    const { id } = await createInquiryForCustomer(actor, staffInquirySchema.parse(base), ip);
    expect(await getInquiry(actor, id)).toMatchObject({ email: null, enteredBy: "负责人", status: "new" });
    expect((await deliveriesOf("inquirySubmitted")).map(({ channel }) => channel)).toEqual(["wecom"]);
    expect(staffInquirySchema.safeParse({ ...base, sendReceipt: true }).success).toBe(false);
    await createInquiryForCustomer(actor, staffInquirySchema.parse({ ...inquiryInput(), sendReceipt: true }), ip);
    expect((await deliveriesOf("inquirySubmitted")).filter(({ channel }) => channel === "email")).toHaveLength(1);
    await expectAppError(
      createInquiryForCustomer(studio.designerA.actor, staffInquirySchema.parse(inquiryInput()), ip),
      "not_found",
    );
  });
});

describe("跟进与提醒", () => {
  const dayOffset = async (days: number) =>
    (await getDb().execute<{ day: string }>(
      sql`select to_char((now() at time zone 'Asia/Shanghai')::date + ${days}::int, 'YYYY-MM-DD') as day`,
    )).rows[0]!.day;

  it("跟进记录写入下次日期，工作台显示今天该跟进的，提醒每个约定只发一次", async () => {
    const { designerA, admin } = studio;
    const { id } = await submit();
    await moveTo(admin.actor, id, "evaluating", { assigneeId: designerA.actor.userId });
    const follow = (nextFollowUpOn: string) =>
      addFollowUp(designerA.actor, followUpSchema.parse({ inquiryId: id, method: "phone", content: "已通话", nextFollowUpOn }));
    await follow(await dayOffset(1));
    expect((await getInquiryBoard(designerA.actor)).due).toEqual([]);
    await remindInquiries();
    const reminders = async () =>
      (await inboxOf(designerA.actor.userId)).filter(({ type }) => type === "inquiryReminder").length;
    expect(await reminders()).toBe(0);

    await follow(await dayOffset(0));
    expect((await getInquiryBoard(designerA.actor)).due.map((item) => item.id)).toEqual([id]);
    expect((await getInquiryBoard(admin.actor)).counts).toMatchObject({ fresh: 0, due: 1, mine: 0 });
    expect((await getInquiryBoard(studio.designerB.actor)).counts.due).toBe(0);
    await remindInquiries();
    await remindInquiries();
    expect(await reminders()).toBe(1);
    // 跟进后不再约定，提醒消失
    await follow("");
    expect((await getInquiryBoard(designerA.actor)).due).toEqual([]);
    expect((await getInquiry(admin.actor, id)).followUps).toMatchObject([
      { author: "设计师甲", method: "phone" }, {}, {},
    ]);
  });

  it("待补充超过 7 天提醒负责人，不自动关闭；负责人停用后改为提醒管理员", async () => {
    const { designerA, admin } = studio;
    const { id } = await submit();
    await moveTo(admin.actor, id, "evaluating", { assigneeId: designerA.actor.userId });
    await moveTo(designerA.actor, id, "awaiting_info", { missingInfo: "立面图" });
    await remindInquiries();
    const titles = async (userId: string) => (await inboxOf(userId)).filter(({ type }) => type === "inquiryReminder");
    expect(await titles(designerA.actor.userId)).toHaveLength(0);
    await getDb().update(inquiries).set({ statusChangedAt: sql`now() - interval '8 days'` });
    await remindInquiries();
    expect(await titles(designerA.actor.userId)).toHaveLength(1);
    expect((await inquiryRow(id)).status).toBe("awaiting_info");
    await getDb().update(users).set({ disabledAt: new Date() }).where(eq(users.id, designerA.actor.userId));
    await remindInquiries();
    expect(await titles(admin.actor.userId)).toHaveLength(1);
  });

  it("R6-T14 发送作品说明：客户收到全文，跟进记录有发送人、时间和文本版本", async () => {
    const { designerA, admin } = studio;
    const { id } = await submit();
    await moveTo(admin.actor, id, "evaluating", { assigneeId: designerA.actor.userId });
    await expectAppError(sendWorksStatement(designerA.actor, id, ip), "conflict", "还没有填写");
    await saveSetting("works", "statement", "网站作品分为两类。\n设计作品为本工作室的方案演示。");
    await expectAppError(sendWorksStatement(studio.designerB.actor, id, ip), "not_found");
    await sendWorksStatement(designerA.actor, id, ip);
    await expectAppError(sendWorksStatement(designerA.actor, id, ip), "conflict", "刚刚已经发送");

    const [delivery] = await deliveriesOf("worksStatement");
    await deliverNotification(delivery!.id, { isLastAttempt: true });
    const mail = mailServer.latest("visitor@example.com")!;
    expect(mail.text).toContain("设计作品为本工作室的方案演示。");
    const { followUps } = await getInquiry(admin.actor, id);
    expect(followUps).toMatchObject([
      {
        method: "statement",
        author: "设计师甲",
        createdAt: expect.any(Date),
        statementVersion: expect.stringMatching(/^\d{4}-\d{2}-\d{2} [0-9a-f]{8}$/),
        statementText: expect.stringContaining("网站作品分为两类"),
      },
    ]);
    // 改过文本后再发，版本不同，旧记录保留当时的全文
    await getDb().update(inquiryFollowUps).set({ createdAt: sql`now() - interval '5 minutes'` });
    await saveSetting("works", "statement", "新的说明。");
    await sendWorksStatement(designerA.actor, id, ip);
    const versions = (await getInquiry(admin.actor, id)).followUps.map((item) => item.statementVersion);
    expect(new Set(versions).size).toBe(2);
    expect(
      await getDb().select().from(auditLogs).where(and(eq(auditLogs.action, "inquiry.statement_sent"), eq(auditLogs.objectId, id))),
    ).toHaveLength(2);
  });

  it("客户没有邮箱时不能发送作品说明，提示先补上", async () => {
    const { actor } = studio.admin;
    await saveSetting("works", "statement", "说明");
    const { id } = await createInquiryForCustomer(actor, staffInquirySchema.parse({ ...inquiryInput(), email: "" }), uniqueIp());
    await expectAppError(sendWorksStatement(actor, id, ip), "conflict", "没有留邮箱");
  });
});
