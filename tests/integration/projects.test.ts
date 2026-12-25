import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import { and, asc, eq, like, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotificationEvent } from "@/config/notifications";
import {
  auditLogs,
  deliverableFiles,
  deliverableReviews,
  deliverableVersions,
  fileDerivatives,
  files,
  notificationDeliveries,
  notifications,
  offlineVouchers,
  projectMilestones,
  statusHistory,
} from "@/db/schema";
import {
  completeUpload,
  createDownload,
  createThumbnail,
  createUpload,
  createUploadSchema,
  removeUpload,
} from "@/modules/file";
import { markImage } from "@/modules/file/watermark";
import {
  approveDeliverable,
  changeRequestSchema,
  createDeliverableUpload,
  deleteDeliverable,
  deliverableUpdateSchema,
  deliverableUploadSchema,
  getDeliverable,
  getMyDeliverable,
  getMyProject,
  getProject,
  getProjectBoard,
  grantRevisions,
  listAwaitingReviews,
  listMessages,
  listMyProjects,
  listProjects,
  milestoneSchema,
  offlineReviewSchema,
  postMessage,
  prepareReviewCopies,
  projectListSchema,
  projectPlanSchema,
  recordOfflineReview,
  releaseDeliverableFile,
  remindProjects,
  removeDeliverableFile,
  removeMilestone,
  removeProjectMember,
  reopenDeliverable,
  requestChanges,
  resolveComment,
  saveMilestone,
  saveProjectPlan,
  setProjectMember,
  submitDeliverable,
  transitionProject,
  updateDeliverable,
} from "@/modules/project";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { deleteObject, putObject } from "@/server/storage";
import { uploadWith } from "../support/cos";
import { createStudio, resetDatabase } from "../support/factory";
import { cosServer, expectAppError, mailServer, startMail } from "../support/integration";
import {
  acceptedProject,
  addDeliverable,
  deliverableRow,
  ip,
  latestVersionId,
  moveProject,
  picture,
  projectRow,
  submitVersion,
  uploadDeliverableFile,
  uploadVoucher,
} from "../support/projects";
import { samples } from "../support/samples";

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

const noticesOf = (type: NotificationEvent) =>
  getDb().select().from(notifications).where(eq(notifications.type, type)).orderBy(asc(notifications.createdAt));
const day = async (offset = 0) => {
  const { rows } = await getDb().execute<{ day: string }>(
    sql`select to_char((now() at time zone 'Asia/Shanghai')::date + ${offset}::int, 'YYYY-MM-DD') as day`,
  );
  return rows[0]!.day;
};
const plan = async (projectId: string, overrides: Record<string, unknown> = {}) => {
  const { version, name, managerId } = await projectRow(projectId);
  return projectPlanSchema.parse({ projectId, version, name, managerId: managerId ?? "", ...overrides });
};

describe("项目管理（R7-06）", () => {
  it("成员加入后看得到项目，移除后立即看不到；别的设计师始终看不到", async () => {
    const { projectId } = await acceptedProject(studio);
    const { admin, designerA, designerB } = studio;
    const member = { projectId, userId: designerB.actor.userId };
    expect((await getProject(designerA.actor, projectId)).number).toMatch(/^XM/);
    await expectAppError(getProject(designerB.actor, projectId), "not_found");
    await expectAppError(setProjectMember(designerA.actor, { ...member, role: "modeling" }, ip), "not_found");
    await setProjectMember(admin.actor, { ...member, role: "modeling" }, ip);
    await setProjectMember(admin.actor, { ...member, role: "drafting" }, ip);
    expect((await getProject(designerB.actor, projectId)).members).toMatchObject([{ role: "drafting", name: "设计师乙" }]);
    expect((await listProjects(designerB.actor, projectListSchema.parse({}))).total).toBe(1);
    await removeProjectMember(admin.actor, member, ip);
    await expectAppError(getProject(designerB.actor, projectId), "not_found");
    expect((await listProjects(designerB.actor, projectListSchema.parse({}))).total).toBe(0);
    await expectAppError(removeProjectMember(admin.actor, member, ip), "not_found");
    await expectAppError(
      setProjectMember(admin.actor, { projectId, userId: studio.customerB.actor.userId, role: "other" }, ip),
      "invalid_input",
    );
  });

  it("改计划要核对版本；换负责人会通知新负责人", async () => {
    const { projectId } = await acceptedProject(studio);
    const input = await plan(projectId, {
      managerId: studio.designerB.actor.userId,
      plannedStartOn: "2027-01-10",
      plannedDeliveryOn: "2027-03-01",
    });
    await expectAppError(saveProjectPlan(studio.designerA.actor, input, ip), "not_found");
    await saveProjectPlan(studio.admin.actor, input, ip);
    await expectAppError(saveProjectPlan(studio.admin.actor, input, ip), "conflict", "刚被其他人改过");
    expect(await projectRow(projectId)).toMatchObject({ plannedDeliveryOn: "2027-03-01", managerId: studio.designerB.actor.userId });
    expect((await noticesOf("projectReminder")).at(-1)).toMatchObject({ recipientId: studio.designerB.actor.userId });
    await expectAppError(getProject(studio.designerA.actor, projectId), "not_found");
  });

  it("里程碑可以增加、修改、删除，按计划日期排列；删除后成果保留", async () => {
    const { projectId } = await acceptedProject(studio);
    const { actor } = studio.admin;
    const save = (input: Record<string, unknown>) =>
      saveMilestone(actor, milestoneSchema.parse({ projectId, milestoneId: "", ...input }), ip);
    await save({ name: "施工图", plannedOn: "2027-03-01" });
    await save({ name: "方案", plannedOn: "2027-02-01" });
    await save({ name: "现场配合" });
    const { milestones } = await getProject(actor, projectId);
    expect(milestones.map(({ name }) => name)).toEqual(["方案", "施工图", "现场配合"]);
    const first = milestones[0]!;
    await save({ milestoneId: first.id, name: "方案与效果图", plannedOn: "2027-02-01", completedOn: "2027-01-30" });
    const deliverableId = await addDeliverable(studio.designerA.actor, projectId, { milestoneId: first.id });
    await expectAppError(removeMilestone(studio.designerA.actor, { projectId, milestoneId: first.id }, ip), "not_found");
    await removeMilestone(actor, { projectId, milestoneId: first.id }, ip);
    expect(await deliverableRow(deliverableId)).toMatchObject({ milestoneId: null });
    await expectAppError(save({ milestoneId: first.id, name: "方案" }), "not_found");
    await expectAppError(addDeliverable(actor, projectId, { milestoneId: first.id }), "invalid_input", "里程碑");
  });

  it("没有登记首笔款时，写明理由才能启动，理由记入历史和审计", async () => {
    const { projectId } = await acceptedProject(studio, { start: false });
    const { version } = await projectRow(projectId);
    const input = { projectId, version, from: "pending", to: "in_progress", settlementNote: "" } as const;
    await expectAppError(transitionProject(studio.designerA.actor, { ...input, reason: "开工" }, ip), "not_found");
    await transitionProject(studio.admin.actor, { ...input, reason: "老客户，先开工" }, ip);
    expect(await projectRow(projectId)).toMatchObject({ status: "in_progress", plannedStartOn: await day() });
    const [history] = await getDb()
      .select()
      .from(statusHistory)
      .where(and(eq(statusHistory.objectId, projectId), eq(statusHistory.toStatus, "in_progress")));
    expect(history).toMatchObject({ reason: "老客户，先开工", actorId: studio.admin.actor.userId });
    const [audit] = await getDb().select().from(auditLogs).where(eq(auditLogs.action, "project.status_changed"));
    expect(audit).toMatchObject({ objectId: projectId, ip, changes: expect.objectContaining({ reason: "老客户，先开工" }) });
    await expectAppError(transitionProject(studio.admin.actor, { ...input, reason: "再点一次" }, ip), "conflict");
  });

  it("暂停的天数不计入工期：交付日和没完成的里程碑顺延，已完成的不变", async () => {
    const { projectId } = await acceptedProject(studio);
    const { actor } = studio.admin;
    await saveProjectPlan(actor, await plan(projectId, { plannedDeliveryOn: "2027-03-01" }), ip);
    for (const [name, completedOn] of [["方案", "2027-01-20"], ["施工图", ""]]) {
      await saveMilestone(actor, milestoneSchema.parse({ projectId, name, plannedOn: "2027-02-01", completedOn }), ip);
    }
    await moveProject(studio, projectId, "paused", { reason: "业主调整方案" });
    const deliverableId = await addDeliverable(actor, projectId);
    await expectAppError(submitVersion(actor, deliverableId), "conflict", "已暂停");
    await getDb().execute(sql`update projects set status_changed_at = now() - interval '7 days' where id = ${projectId}`);
    await moveProject(studio, projectId, "in_progress");
    expect(await projectRow(projectId)).toMatchObject({ pausedDays: 7, plannedDeliveryOn: "2027-03-08" });
    const milestones = await getDb().select().from(projectMilestones).orderBy(asc(projectMilestones.position));
    expect(milestones.map(({ plannedOn }) => plannedOn)).toEqual(["2027-02-01", "2027-02-08"]);
  });

  it("必交成果全部确认后才能交付；交付后可以退回或完结；结束后不能再改", async () => {
    const { projectId } = await acceptedProject(studio);
    const { admin, designerA, customerA } = studio;
    await expectAppError(moveProject(studio, projectId, "delivered"), "conflict", "还没有必交成果");
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    await addDeliverable(designerA.actor, projectId, { name: "备选方案", isRequired: false });
    await expectAppError(moveProject(studio, projectId, "delivered"), "conflict", "还有 1 项");
    const { versionId } = await submitVersion(designerA.actor, deliverableId);
    await approveDeliverable(customerA.actor, { deliverableId, versionId }, ip);
    await moveProject(studio, projectId, "delivered");
    expect((await projectRow(projectId)).deliveredOn).toBe(await day());
    await expectAppError(reopenDeliverable(admin.actor, { deliverableId, reason: "改字体" }, ip), "conflict", "退回进行中");
    await moveProject(studio, projectId, "in_progress", { reason: "补一张图" });
    expect((await projectRow(projectId)).deliveredOn).toBeNull();
    await moveProject(studio, projectId, "delivered");
    await moveProject(studio, projectId, "completed", { settlementNote: "尾款已收" });
    await expectAppError(saveProjectPlan(admin.actor, await plan(projectId), ip), "conflict", "已经结束");
    await expectAppError(addDeliverable(admin.actor, projectId), "conflict", "已经结束");
    const seen = JSON.stringify(await getMyProject(customerA.actor, projectId));
    expect(seen).not.toMatch(/尾款已收|补一张图|老客户/);
  });
});

describe("成果与审核（R7-07、R7-08）", () => {
  it("R7-T7 提交、修改、新版、确认走一遍，版本、意见、次数、时间、操作人都有记录", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, customerA } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    expect(await listAwaitingReviews(customerA.actor)).toEqual([]);

    const first = await submitVersion(designerA.actor, deliverableId, "第一稿，重点看檐口");
    expect(await listAwaitingReviews(customerA.actor)).toMatchObject([{ id: deliverableId, submittedVersion: 1 }]);
    // 列表、详情和工作台的数字，各查询写法不同，结果要一致
    const counts = { deliverableTotal: 1, inReviewTotal: 1, approvedTotal: 0 };
    expect((await listMyProjects(customerA.actor, 1)).items).toMatchObject([counts]);
    expect((await listProjects(designerA.actor, projectListSchema.parse({}))).items).toMatchObject([counts]);
    for (const project of [await getMyProject(customerA.actor, projectId), await getProject(designerA.actor, projectId)]) {
      expect(project).toMatchObject({ ...counts, deliverables: [{ id: deliverableId, submittedVersion: 1 }] });
    }
    const input = { deliverableId, versionId: first.versionId };
    await requestChanges(customerA.actor, { ...input, comments: ["顶部太亮", "入口再加强"] }, ip);
    expect(await getProjectBoard(designerA.actor)).toMatchObject({ inProgress: 1, changesRequested: 1 });
    expect(await getMyDeliverable(customerA.actor, deliverableId)).toMatchObject({ status: "changes_requested", remaining: 2 });

    const { versions } = await getDeliverable(designerA.actor, deliverableId);
    const [comment] = versions[0]!.reviews[0]!.comments;
    await resolveComment(designerA.actor, { commentId: comment!.id, resolution: "檐口亮度降低三成" });
    const second = await submitVersion(designerA.actor, deliverableId, "按意见修改", "#334155");
    await expectAppError(
      resolveComment(designerA.actor, { commentId: comment!.id, resolution: "改口" }),
      "conflict",
    );
    await approveDeliverable(customerA.actor, { deliverableId, versionId: second.versionId }, ip);

    const seen = await getMyDeliverable(customerA.actor, deliverableId);
    expect(seen).toMatchObject({ status: "approved", usedRevisions: 1, remaining: 2 });
    expect(seen.versions).toMatchObject([
      { versionNumber: 2, note: "按意见修改", reviews: [{ conclusion: "approved", channel: "customer", isMine: true }] },
      {
        versionNumber: 1,
        note: "第一稿，重点看檐口",
        reviews: [
          {
            conclusion: "changes_requested",
            comments: [
              { content: "顶部太亮", resolution: "檐口亮度降低三成" },
              { content: "入口再加强", resolution: null },
            ],
          },
        ],
      },
    ]);
    const reviews = await getDb().select().from(deliverableReviews).orderBy(asc(deliverableReviews.createdAt));
    expect(reviews).toMatchObject([
      { conclusion: "changes_requested", actorId: customerA.actor.userId, ip, createdAt: expect.any(Date) },
      { conclusion: "approved", actorId: customerA.actor.userId, ip },
    ]);
    const history = await getDb()
      .select({ to: statusHistory.toStatus, actorId: statusHistory.actorId })
      .from(statusHistory)
      .where(eq(statusHistory.objectId, deliverableId))
      .orderBy(asc(statusHistory.createdAt));
    const [designer, customer] = [designerA.actor.userId, customerA.actor.userId];
    expect(history).toEqual([
      { to: "drafting", actorId: designer },
      { to: "in_review", actorId: designer },
      { to: "changes_requested", actorId: customer },
      { to: "in_review", actorId: designer },
      { to: "approved", actorId: customer },
    ]);
  });

  it("提交要有预览版、正式版和版本说明，文件都要通过校验", async () => {
    const { projectId } = await acceptedProject(studio);
    const { actor } = studio.designerA;
    const deliverableId = await addDeliverable(actor, projectId);
    const submit = () => submitDeliverable(actor, { deliverableId, note: "第一稿" }, ip);
    await expectAppError(submit(), "conflict", "预览版");
    await uploadDeliverableFile(actor, deliverableId, "preview", { name: "a.jpg", body: await picture() });
    await expectAppError(submit(), "conflict", "正式版");
    // 内容与扩展名不符，校验后被拒绝
    const broken = await uploadDeliverableFile(actor, deliverableId, "final", { name: "a.dwg", body: samples.pdf! });
    await expectAppError(submit(), "conflict", "没有通过校验");
    await removeDeliverableFile(actor, { deliverableId, fileId: broken });
    await uploadDeliverableFile(actor, deliverableId, "final", { name: "a.dwg", body: samples.dwg! });
    await submit();
    expect((await deliverableRow(deliverableId)).status).toBe("in_review");
  });

  it("项目没启动时可以准备文件，但不能提交给客户", async () => {
    const { projectId } = await acceptedProject(studio, { start: false });
    const deliverableId = await addDeliverable(studio.designerA.actor, projectId);
    await expectAppError(submitVersion(studio.designerA.actor, deliverableId), "conflict", "还没有启动");
  });

  it("上传人可以撤回还没提交的文件；提交后不能撤回、移除或再加", async () => {
    const { projectId } = await acceptedProject(studio);
    const { actor } = studio.designerA;
    const deliverableId = await addDeliverable(actor, projectId);
    const wrong = await uploadDeliverableFile(actor, deliverableId, "preview", { name: "传错.jpg", body: await picture() });
    await expectAppError(removeUpload(studio.designerB.actor, wrong, releaseDeliverableFile), "not_found");
    await removeUpload(actor, wrong, releaseDeliverableFile);
    expect(await getDb().select().from(deliverableFiles)).toEqual([]);
    const { previewId } = await submitVersion(actor, deliverableId);
    await expectAppError(removeUpload(actor, previewId, releaseDeliverableFile), "not_found");
    await expectAppError(removeDeliverableFile(actor, { deliverableId, fileId: previewId }), "conflict", "等客户审核");
    await expectAppError(
      uploadDeliverableFile(actor, deliverableId, "preview", { name: "b.jpg", body: await picture() }),
      "conflict",
      "等客户审核",
    );
  });

  it("两个人同时上传，仍归在同一个版本", async () => {
    const { projectId } = await acceptedProject(studio);
    const deliverableId = await addDeliverable(studio.designerA.actor, projectId);
    const ticket = (actor: typeof studio.admin.actor, name: string) =>
      createDeliverableUpload(
        actor,
        deliverableUploadSchema.parse({ deliverableId, kind: "preview", name, size: 10, modifiedAt: 1 }),
      );
    await Promise.all([
      ticket(studio.designerA.actor, "a.jpg"),
      ticket(studio.admin.actor, "b.jpg"),
      ticket(studio.designerA.actor, "c.jpg"),
    ]);
    expect(await getDb().select().from(deliverableVersions)).toHaveLength(1);
    expect(await getDb().select().from(deliverableFiles)).toHaveLength(3);
  });

  it("R7-T8 次数用完后提示另行报价；管理员放行后可以继续", async () => {
    const { projectId } = await acceptedProject(studio, { quote: { includedRevisions: 1 } });
    const { designerA, customerA, admin } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId, { includedRevisions: 9 });
    // 设计师不能自己改约定的次数
    expect((await deliverableRow(deliverableId)).includedRevisions).toBe(1);
    const change = async () =>
      requestChanges(
        customerA.actor,
        { deliverableId, versionId: await latestVersionId(deliverableId), comments: ["再改"] },
        ip,
      );
    await submitVersion(designerA.actor, deliverableId);
    await change();
    await submitVersion(designerA.actor, deliverableId, "第二稿");
    await expectAppError(change(), "conflict", "需要另行报价");
    expect(await deliverableRow(deliverableId)).toMatchObject({ status: "in_review", usedRevisions: 1 });
    const grant = { deliverableId, count: 1, reason: "客户已口头同意加价" };
    await expectAppError(grantRevisions(designerA.actor, grant, ip), "not_found");
    await grantRevisions(admin.actor, grant, ip);
    await change();
    expect(await deliverableRow(deliverableId)).toMatchObject({ status: "changes_requested", usedRevisions: 2 });
    const [audit] = await getDb().select().from(auditLogs).where(eq(auditLogs.action, "deliverable.revisions_granted"));
    expect(audit).toMatchObject({ actorId: admin.actor.userId, changes: expect.objectContaining({ count: 1 }) });
  });

  it("同时点两次提出修改，只算一次", async () => {
    const { projectId } = await acceptedProject(studio);
    const deliverableId = await addDeliverable(studio.designerA.actor, projectId);
    const { versionId } = await submitVersion(studio.designerA.actor, deliverableId);
    const input = { deliverableId, versionId, comments: ["顶部太亮"] };
    const results = await Promise.allSettled([1, 2, 3].map(() => requestChanges(studio.customerA.actor, input, ip)));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect((await deliverableRow(deliverableId)).usedRevisions).toBe(1);
  });

  it("停在旧版页面答复，会被拒绝并提示看新版", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, customerA } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const first = await submitVersion(designerA.actor, deliverableId);
    await requestChanges(customerA.actor, { deliverableId, versionId: first.versionId, comments: ["改"] }, ip);
    await submitVersion(designerA.actor, deliverableId, "第二稿");
    await expectAppError(
      approveDeliverable(customerA.actor, { deliverableId, versionId: first.versionId }, ip),
      "conflict",
      "更新的第 2 版",
    );
    expect(changeRequestSchema.safeParse({ deliverableId, versionId: first.versionId, comments: [] }).success).toBe(false);
  });

  it("R7-T9 确认后不能替换文件；校验值与确认时一致；内容被动过就不能确认", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, customerA, admin } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const { previewId, finalId, versionId } = await submitVersion(designerA.actor, deliverableId);
    const storedFiles = await getDb().select().from(files).orderBy(asc(files.createdAt));
    const final = storedFiles.find(({ id }) => id === finalId)!;

    // 绕过系统直接换掉存储里的源文件
    const original = Buffer.concat([samples.dwg!, Buffer.alloc(final.size - samples.dwg!.length, 1)]);
    const errors = vi.spyOn(getLogger(), "error").mockImplementation(() => undefined);
    await putObject("private", final.objectKey, original, "image/vnd.dwg");
    await expectAppError(approveDeliverable(customerA.actor, { deliverableId, versionId }, ip), "conflict", "文件有异常");
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ alert: "file_tampered", fileId: finalId }), expect.any(String));
    await deleteObject("private", final.objectKey);
    await expectAppError(approveDeliverable(customerA.actor, { deliverableId, versionId }, ip), "conflict", "文件有异常");
    expect((await deliverableRow(deliverableId)).status).toBe("in_review");

    // 提一次修改，重新提交一版正常的再确认
    await requestChanges(customerA.actor, { deliverableId, versionId, comments: ["改"] }, ip);
    const next = await submitVersion(designerA.actor, deliverableId, "第二稿", "#0f766e");
    await approveDeliverable(customerA.actor, { deliverableId, versionId: next.versionId }, ip);
    const [review] = await getDb().select().from(deliverableReviews).where(eq(deliverableReviews.conclusion, "approved"));
    const current = await getDb().select().from(files);
    expect(review!.files).toHaveLength(2);
    for (const item of review!.files) {
      expect(current.find(({ id }) => id === item.fileId)!.checksum).toBe(item.checksum);
    }

    for (const { actor } of [designerA, admin]) {
      await expectAppError(
        uploadDeliverableFile(actor, deliverableId, "final", { name: "换.dwg", body: samples.dwg! }),
        "conflict",
        "已经确认",
      );
    }
    const { finalId: approvedFinal } = next;
    await expect(getDb().delete(deliverableFiles).where(eq(deliverableFiles.fileId, approvedFinal))).rejects.toThrow();
    await expect(
      getDb().insert(deliverableFiles).values({ versionId: next.versionId, fileId: previewId, kind: "final" }),
    ).rejects.toThrow();
    await expect(getDb().update(deliverableVersions).set({ note: "偷改" })).rejects.toThrow();
    await expect(getDb().update(deliverableReviews).set({ ip: "1.1.1.1" })).rejects.toThrow();
    await expect(getDb().delete(deliverableReviews)).rejects.toThrow();
  });

  it("只有管理员写明原因可以重新打开；原确认记录保留，不扣次数", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, customerA, admin } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const { versionId } = await submitVersion(designerA.actor, deliverableId);
    await expectAppError(reopenDeliverable(admin.actor, { deliverableId, reason: "改" }, ip), "conflict");
    await approveDeliverable(customerA.actor, { deliverableId, versionId }, ip);
    const input = { deliverableId, reason: "业主要求统一字体" };
    await expectAppError(reopenDeliverable(designerA.actor, input, ip), "not_found");
    await reopenDeliverable(admin.actor, input, ip);
    expect(await deliverableRow(deliverableId)).toMatchObject({ status: "changes_requested", usedRevisions: 0 });
    await submitVersion(designerA.actor, deliverableId, "统一字体");
    expect(await getDb().select().from(deliverableReviews)).toHaveLength(1);
  });

  it("提交过的成果项不能删，没提交的可以；次数不能改得比已用的少", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, admin, customerA } = studio;
    const spare = await addDeliverable(designerA.actor, projectId, { name: "建错了" });
    const fileId = await uploadDeliverableFile(designerA.actor, spare, "preview", { name: "a.jpg", body: await picture() });
    await deleteDeliverable(designerA.actor, { deliverableId: spare }, ip);
    const [discarded] = await getDb().select().from(files).where(eq(files.id, fileId));
    expect(discarded!.deletedAt).not.toBeNull();

    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const { versionId } = await submitVersion(designerA.actor, deliverableId);
    await expectAppError(deleteDeliverable(admin.actor, { deliverableId }, ip), "conflict", "已经提交给客户");
    await requestChanges(customerA.actor, { deliverableId, versionId, comments: ["改"] }, ip);
    const update = (includedRevisions: number) =>
      updateDeliverable(
        admin.actor,
        deliverableUpdateSchema.parse({ deliverableId, name: "改名", type: "detail", milestoneId: "", isRequired: false, includedRevisions }),
        ip,
      );
    await expectAppError(update(0), "conflict", "已经用了 1 次");
    await update(5);
    expect(await deliverableRow(deliverableId)).toMatchObject({ name: "改名", includedRevisions: 5, isRequired: false });
  });
});

describe("线下确认（R7-T6）", () => {
  it("员工不能代客户确认或提修改；管理员凭凭证登记，记录写明是线下", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, admin, customerA } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const { versionId } = await submitVersion(designerA.actor, deliverableId);
    for (const { actor } of [admin, designerA]) {
      await expectAppError(approveDeliverable(actor, { deliverableId, versionId }, ip), "not_found");
      await expectAppError(requestChanges(actor, { deliverableId, versionId, comments: ["代点"] }, ip), "not_found");
    }
    const base = { deliverableId, versionId, note: "客户在微信里回复同意" };
    const withoutFile = offlineReviewSchema.parse({ ...base, conclusion: "approved", fileIds: [crypto.randomUUID()] });
    await expectAppError(recordOfflineReview(admin.actor, withoutFile, ip), "conflict");
    expect((await deliverableRow(deliverableId)).status).toBe("in_review");

    const fileId = await uploadVoucher(admin.actor);
    const input = offlineReviewSchema.parse({ ...base, conclusion: "approved", fileIds: [fileId] });
    await expectAppError(recordOfflineReview(designerA.actor, input, ip), "not_found");
    await recordOfflineReview(admin.actor, input, ip);
    const [review] = await getDb().select().from(deliverableReviews);
    expect(review).toMatchObject({ channel: "offline", actorId: admin.actor.userId, conclusion: "approved" });
    expect(await getDb().select().from(offlineVouchers)).toMatchObject([{ reviewId: review!.id, fileId }]);
    expect((await getDeliverable(admin.actor, deliverableId)).vouchers).toMatchObject([{ fileId }]);
    expect((await getDeliverable(designerA.actor, deliverableId)).vouchers).toEqual([]);
    const seen = await getMyDeliverable(customerA.actor, deliverableId);
    expect(seen.versions[0]!.reviews).toMatchObject([{ channel: "offline", isMine: false }]);
    expect(JSON.stringify(seen)).not.toMatch(/微信|203\.0\.113|签字确认/);
  });

  it("线下提出的修改同样扣一次，意见逐条留下", async () => {
    const { projectId } = await acceptedProject(studio);
    const deliverableId = await addDeliverable(studio.designerA.actor, projectId);
    const { versionId } = await submitVersion(studio.designerA.actor, deliverableId);
    const input = offlineReviewSchema.parse({
      deliverableId,
      versionId,
      conclusion: "changes_requested",
      comments: ["顶部太亮", "入口加强"],
      note: "电话沟通",
      fileIds: [await uploadVoucher(studio.admin.actor)],
    });
    await recordOfflineReview(studio.admin.actor, input, ip);
    expect(await getMyDeliverable(studio.customerA.actor, deliverableId)).toMatchObject({
      status: "changes_requested",
      remaining: 2,
      versions: [{ reviews: [{ comments: [{ content: "顶部太亮" }, { content: "入口加强" }] }] }],
    });
  });
});

describe("文件的查看范围", () => {
  it("R7-T10 正式版对客户关闭并说明原因；别人的文件只说不存在；员工按项目查看", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, designerB, customerA, customerB, admin } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const draft = await uploadDeliverableFile(designerA.actor, deliverableId, "final", { name: "未提交.dwg", body: samples.dwg! });
    const open = (actor: typeof admin.actor, fileId: string) => createDownload(actor, fileId, { mode: "attachment", ip });
    // 还没提交的，客户连有这个文件都不知道
    await expectAppError(open(customerA.actor, draft), "not_found");
    const { finalId, previewId, versionId } = await submitVersion(designerA.actor, deliverableId);
    await expectAppError(open(customerA.actor, finalId), "conflict", "在您确认成果");
    await approveDeliverable(customerA.actor, { deliverableId, versionId }, ip);
    await expectAppError(open(customerA.actor, finalId), "conflict", "款项结清后");
    for (const fileId of [finalId, previewId]) {
      await expectAppError(open(customerB.actor, fileId), "not_found");
      await expectAppError(open(designerB.actor, fileId), "not_found");
      await expect(open(designerA.actor, fileId)).resolves.toContain("http");
      await expect(open(admin.actor, fileId)).resolves.toContain("http");
    }
  });

  it("审核稿生成之前，客户拿不到没有水印的预览版，包括缩略图，也不能先答复", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, customerA, customerB, admin } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const { previewId, versionId } = await submitVersion(designerA.actor, deliverableId, "第一稿", undefined, { copies: false });
    await expectAppError(createDownload(customerA.actor, previewId, { mode: "inline", ip }), "conflict", "正在生成");
    await expectAppError(createThumbnail(customerA.actor, previewId), "not_found");
    await expectAppError(createThumbnail(customerA.actor, previewId, "large"), "not_found");
    await expect(createThumbnail(designerA.actor, previewId)).resolves.toHaveProperty("body");
    expect((await getMyDeliverable(customerA.actor, deliverableId)).versions[0]!.files).toMatchObject([
      { fileId: previewId, reviewReady: false },
      { kind: "final" },
    ]);
    const target = { deliverableId, versionId };
    await expectAppError(approveDeliverable(customerA.actor, target, ip), "conflict", "审核稿还在生成");
    await expectAppError(requestChanges(customerA.actor, { ...target, comments: ["改"] }, ip), "conflict", "审核稿还在生成");
    // 别人的成果，不能从提示里看出它存在
    await expectAppError(approveDeliverable(customerB.actor, target, ip), "not_found");
    // 客户在线下看过图的，不受影响
    const fileIds = [await uploadVoucher(admin.actor)];
    await recordOfflineReview(
      admin.actor,
      offlineReviewSchema.parse({ ...target, conclusion: "approved", note: "当面看过打印稿", fileIds }),
      ip,
    );
    expect((await deliverableRow(deliverableId)).status).toBe("approved");
  });

  it("R7-T10 客户下载和查看的都是带水印的副本，员工拿到原文件；原文件不变，任务重做结果相同", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, customerA, customerB } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const upload = (name: string, body: Buffer) =>
      uploadDeliverableFile(designerA.actor, deliverableId, "preview", { name, body });
    const document = await PDFDocument.create();
    document.addPage([842, 595]);
    const originals = {
      pdf: Buffer.from(await document.save()),
      mp4: Buffer.concat([samples.mp4!, Buffer.from("视频内容")]),
      jpg: await picture(),
    };
    const pdfId = await upload("布置图.pdf", originals.pdf);
    const videoId = await upload("漫游.mp4", originals.mp4);
    const { previewId, versionId } = await submitVersion(designerA.actor, deliverableId);
    await prepareReviewCopies(versionId);

    const fetchAs = async (actor: typeof customerA.actor, fileId: string) => {
      const response = await fetch(await createDownload(actor, fileId, { mode: "attachment", ip }));
      const name = decodeURIComponent(response.headers.get("content-disposition") ?? "");
      return { name, body: Buffer.from(await response.arrayBuffer()) };
    };
    for (const [fileId, original] of [[previewId, originals.jpg], [pdfId, originals.pdf]] as const) {
      expect((await fetchAs(designerA.actor, fileId)).body.equals(original)).toBe(true);
      const copy = await fetchAs(customerA.actor, fileId);
      expect(copy.body.equals(original)).toBe(false);
      expect(copy.name).toContain("审核稿-");
      await expectAppError(createDownload(customerB.actor, fileId, { mode: "attachment", ip }), "not_found");
    }
    // 与直接加水印的结果一致：写的是这个项目的编号和提交日期
    const { number } = await projectRow(projectId);
    const text = `审核稿 ${number} ${await day()}`;
    const path = join(tmpdir(), `liugong-test-${randomUUID()}.jpg`);
    await writeFile(path, originals.jpg);
    const expected = await markImage(path, "jpg", { width: 1600, height: 900 }, text);
    await rm(path);
    expect((await fetchAs(customerA.actor, previewId)).body.equals(expected.body)).toBe(true);
    expect((await fetchAs(customerA.actor, videoId)).body.equals(originals.mp4)).toBe(true);

    // 缩略图和大图同样带水印
    const small = await createThumbnail(customerA.actor, previewId);
    const large = await createThumbnail(customerA.actor, previewId, "large");
    const plain = await createThumbnail(designerA.actor, previewId);
    expect(small).not.toEqual(plain);
    expect("body" in large && (await sharp(large.body).metadata()).width).toBe(1600);

    const copies = await getDb().select().from(fileDerivatives).where(like(fileDerivatives.variant, "review%"));
    expect(copies.map(({ variant, bucket }) => `${bucket}/${variant}`).sort()).toEqual([
      "private/review",
      "private/review",
      "private/review-large",
      "private/review-small",
    ]);
  });

  it("存储里的预览版被动过时不生成审核稿，任务报错后可以重试", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const { previewId, versionId } = await submitVersion(designerA.actor, deliverableId, "第一稿", undefined, { copies: false });
    const [file] = await getDb().select().from(files).where(eq(files.id, previewId));
    await putObject("private", file!.objectKey, await picture("#ff0000"), "image/jpeg");
    await expect(prepareReviewCopies(versionId)).rejects.toThrow("不一致");
    await putObject("private", file!.objectKey, await picture(), "image/jpeg");
    await prepareReviewCopies(versionId);
    expect((await getMyDeliverable(studio.customerA.actor, deliverableId)).versions[0]!.files[0]).toMatchObject({ reviewReady: true });
  });

  it("加不了水印的预览版在上传时就被拒绝，并说明原因；作为正式版不受限制", async () => {
    const { projectId } = await acceptedProject(studio);
    const { actor } = studio.designerA;
    const deliverableId = await addDeliverable(actor, projectId);
    vi.spyOn(getLogger(), "warn").mockImplementation(() => undefined);
    const document = await PDFDocument.create();
    document.addPage();
    document.encrypt({ userPassword: "", ownerPassword: "secret" });
    const locked = Buffer.from(await document.save());
    const huge = await sharp({ create: { width: 10_000, height: 8_001, channels: 3, background: "#ffffff" } })
      .png({ compressionLevel: 1 })
      .toBuffer();
    const hugeWebp = await sharp({ create: { width: 8_000, height: 5_001, channels: 3, background: "#ffffff" } })
      .webp({ effort: 0 })
      .toBuffer();
    const stateOf = async (kind: "preview" | "final", name: string, body: Buffer) => {
      const id = await uploadDeliverableFile(actor, deliverableId, kind, { name, body });
      const [row] = await getDb().select().from(files).where(eq(files.id, id));
      return `${row!.status} ${row!.rejectReason ?? ""}`;
    };
    expect(await stateOf("preview", "加密.pdf", locked)).toContain("rejected PDF 设了密码或限制编辑");
    expect(await stateOf("preview", "残缺.pdf", samples.pdf!)).toContain("rejected PDF 内容不完整");
    expect(await stateOf("preview", "超大.png", huge)).toContain("rejected 图片超过 8000 万像素");
    expect(await stateOf("preview", "超大.webp", hugeWebp)).toContain("rejected 图片超过 4000 万像素，请缩小，或导出为 JPG");
    expect(await stateOf("final", "加密.pdf", locked)).toBe("available ");
  });

  it("设计师和客户不能绕过成果上传；报价单谁都不能上传", async () => {
    const scene = { scene: "deliverableFinal", draftId: crypto.randomUUID(), name: "a.dwg", size: 100, modifiedAt: 1 };
    for (const { actor } of [studio.designerA, studio.customerA]) {
      await expectAppError(createUpload(actor, createUploadSchema.parse(scene)), "not_found");
    }
    const quotePdf = { ...scene, scene: "quotePdf", name: "a.pdf" };
    await expectAppError(createUpload(studio.admin.actor, createUploadSchema.parse(quotePdf)), "not_found");
  });

  it("E7 其他客户和没参与的设计师看不到项目，也不能操作", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, designerB, customerA, customerB } = studio;
    const deliverableId = await addDeliverable(designerA.actor, projectId);
    const { versionId } = await submitVersion(designerA.actor, deliverableId);
    const message = { projectId, content: "越权", isInternal: false };
    for (const call of [
      () => getMyProject(customerB.actor, projectId),
      () => getMyDeliverable(customerB.actor, deliverableId),
      () => approveDeliverable(customerB.actor, { deliverableId, versionId }, ip),
      () => requestChanges(customerB.actor, { deliverableId, versionId, comments: ["越权"] }, ip),
      () => postMessage(customerB.actor, message),
      () => getProject(designerB.actor, projectId),
      () => getDeliverable(designerB.actor, deliverableId),
      () => addDeliverable(designerB.actor, projectId),
      () => submitDeliverable(designerB.actor, { deliverableId, note: "越权" }, ip),
      () => postMessage(designerB.actor, message),
      // 客户不能走员工页面的查询和操作
      () => getProject(customerA.actor, projectId),
      () => getDeliverable(customerA.actor, deliverableId),
      () => listProjects(customerA.actor, projectListSchema.parse({})),
      () => getProjectBoard(customerA.actor),
      () => addDeliverable(customerA.actor, projectId),
      () => submitDeliverable(customerA.actor, { deliverableId, note: "越权" }, ip),
    ]) {
      await expectAppError(call(), "not_found");
    }
    expect((await listMyProjects(customerB.actor, 1)).items).toEqual([]);
    expect(await listAwaitingReviews(customerB.actor)).toEqual([]);
    expect((await listMessages(customerB.actor, projectId)).items).toEqual([]);
    expect((await listMessages(designerB.actor, projectId)).items).toEqual([]);
  });
});

describe("项目留言（R7-10）", () => {
  it("R7-T11 内部留言不返回给客户，也不通知客户；客户不能写内部留言", async () => {
    const { projectId } = await acceptedProject(studio);
    const { designerA, customerA, admin } = studio;
    await postMessage(designerA.actor, { projectId, content: "这个客户预算很紧", isInternal: true });
    await postMessage(designerA.actor, { projectId, content: "请补充立面图", isInternal: false });
    await postMessage(customerA.actor, { projectId, content: "明天发", isInternal: true });

    const seen = await listMessages(customerA.actor, projectId);
    expect(seen.items.map(({ content }) => content)).toEqual(["请补充立面图", "明天发"]);
    expect(JSON.stringify(seen)).not.toContain("预算很紧");
    expect((await listMessages(admin.actor, projectId)).items).toMatchObject([
      { content: "这个客户预算很紧", isInternal: true, author: "设计师甲" },
      { isInternal: false },
      { content: "明天发", isInternal: false, fromCustomer: true },
    ]);
    const notices = await noticesOf("projectMessage");
    const forCustomer = notices.filter(({ recipientId }) => recipientId === customerA.actor.userId);
    expect(forCustomer).toHaveLength(1);
    expect(JSON.stringify(notices)).not.toMatch(/预算很紧|立面图|明天发/);
    const mails = await getDb().select().from(notificationDeliveries).where(eq(notificationDeliveries.template, "projectMessage"));
    expect(mails).toHaveLength(1);
  });

  it("一小时内给客户的多条留言合成一封邮件", async () => {
    const { projectId } = await acceptedProject(studio);
    for (const content of ["一", "二", "三"]) {
      await postMessage(studio.admin.actor, { projectId, content, isInternal: false });
    }
    const mails = await getDb().select().from(notificationDeliveries).where(eq(notificationDeliveries.template, "projectMessage"));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.params).toMatchObject({ count: 3 });
  });

  it("留言可以往前翻页", async () => {
    const { projectId } = await acceptedProject(studio);
    await getDb().execute(sql`
      insert into project_messages (project_id, author_id, content, is_internal, created_at)
      select ${projectId}, ${studio.admin.actor.userId}, '第' || n || '条', false, now() - make_interval(mins => 100 - n)
      from generate_series(1, 60) n`);
    const latest = await listMessages(studio.customerA.actor, projectId);
    expect([latest.items.length, latest.hasMore, latest.items.at(-1)!.content]).toEqual([50, true, "第60条"]);
    const older = await listMessages(studio.customerA.actor, projectId, latest.items[0]!.createdAt);
    expect([older.items.length, older.hasMore, older.items[0]!.content]).toEqual([10, false, "第1条"]);
  });
});

describe("提醒（R7-12）", () => {
  it("审核超过三天提醒客户和负责人，每版一次", async () => {
    const { projectId } = await acceptedProject(studio);
    const deliverableId = await addDeliverable(studio.designerA.actor, projectId);
    await submitVersion(studio.designerA.actor, deliverableId);
    await remindProjects();
    expect(await noticesOf("deliverableReminder")).toEqual([]);
    await getDb().execute(sql`update deliverables set status_changed_at = now() - interval '73 hours'`);
    await remindProjects();
    await remindProjects();
    expect((await noticesOf("deliverableReminder")).map(({ recipientId }) => recipientId).sort()).toEqual(
      [studio.customerA.actor.userId, studio.designerA.actor.userId].sort(),
    );
  });

  it("交付日和里程碑临近、逾期各提醒负责人一次；客户不收", async () => {
    const { projectId } = await acceptedProject(studio);
    const { actor } = studio.admin;
    await saveProjectPlan(actor, await plan(projectId, { plannedStartOn: "", plannedDeliveryOn: await day(3) }), ip);
    await saveMilestone(actor, milestoneSchema.parse({ projectId, name: "方案", plannedOn: await day(-1) }), ip);
    await saveMilestone(actor, milestoneSchema.parse({ projectId, name: "已完成", plannedOn: await day(-1), completedOn: await day(-2) }), ip);
    await saveMilestone(actor, milestoneSchema.parse({ projectId, name: "还早", plannedOn: await day(4) }), ip);
    const before = (await noticesOf("projectReminder")).length;
    await remindProjects();
    await remindProjects();
    const notices = (await noticesOf("projectReminder")).slice(before);
    expect(notices.map(({ body }) => body).sort()).toEqual([
      expect.stringContaining("里程碑“方案”计划"),
      expect.stringContaining("项目计划"),
    ]);
    expect(notices.every(({ recipientId }) => recipientId === studio.designerA.actor.userId)).toBe(true);
    expect(await getProjectBoard(studio.designerA.actor)).toEqual({ pending: 0, inProgress: 1, overdue: 0, changesRequested: 0 });
  });
});

it("没传完就关掉页面，重选同一文件会接着原来的记录", async () => {
  const { projectId } = await acceptedProject(studio);
  const { actor } = studio.designerA;
  const deliverableId = await addDeliverable(actor, projectId);
  const body = await picture();
  const input = deliverableUploadSchema.parse({ deliverableId, kind: "preview", name: "a.jpg", size: body.length, modifiedAt: 1 });
  const first = await createDeliverableUpload(actor, input);
  const again = await createDeliverableUpload(actor, input);
  expect(again.fileId).toBe(first.fileId);
  await uploadWith(again, body);
  await completeUpload(actor, again.fileId);
  expect(await getDb().select().from(deliverableFiles)).toHaveLength(1);
});
