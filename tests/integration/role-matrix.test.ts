import { readFileSync, globSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  contractFiles,
  faqs,
  invoices,
  notificationDeliveries,
  notifications,
  paymentVouchers,
  projectMilestones,
  revisionComments,
  services,
  works,
} from "@/db/schema";
import { seedBaseData } from "@/db/seed";
import * as content from "@/modules/content";
import * as dashboard from "@/modules/dashboard";
import * as file from "@/modules/file";
import * as finance from "@/modules/finance";
import * as identity from "@/modules/identity";
import type { Actor } from "@/modules/identity";
import * as inquiry from "@/modules/inquiry";
import * as notification from "@/modules/notification";
import * as operation from "@/modules/operation";
import * as privacy from "@/modules/privacy";
import * as project from "@/modules/project";
import * as quote from "@/modules/quote";
import { closeDb, getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { closeBoss } from "@/server/jobs";
import { createFailedDelivery, createStudio, createUser, resetDatabase, signInAs } from "../support/factory";
import { addContract, contractInput, pay } from "../support/finance";
import { inquiryInput, inquiryRow, submit, uploadAttachment } from "../support/inquiries";
import { cosServer, mailServer, startMail } from "../support/integration";
import {
  acceptedProject,
  addDeliverable,
  draftQuote,
  evaluatingInquiry,
  ip,
  quoteContent,
  quoteRow,
  sentQuote,
  submitVersion,
  uploadVoucher,
} from "../support/projects";
import { designWork, importWorks } from "../support/works";

/**
 * 角色与操作的完整对照（R8-T7，handoff 12.2）。
 *
 * 页面和接口用到的每个业务函数都要出现在下面的表里，漏掉一个第一条测试就会失败。
 * 每一项依次由六个人尝试同一个真实存在的对象，1 为允许，0 为拒绝：
 *   客户甲（数据属于他）、客户乙（无关）、设计师甲（负责并参与）、设计师乙（没有参与）、
 *   管理员、没有开启两步验证的管理员。
 * 访客没有登录，进不到业务函数，由端到端测试覆盖（tests/e2e/access.spec.ts）。
 */
const people = ["客户甲", "客户乙", "设计师甲", "设计师乙", "管理员", "未开两步验证的管理员"] as const;

const STALE = 999_999;
const PHONE = "13912345678";
const TAX = "91330100MA2ABCDE1X";
const upload = { size: 1000, modifiedAt: 1 };

async function buildWorld() {
  const studio = await createStudio();
  const admin = studio.admin.actor;
  const { actor: designer } = studio.designerA;
  const customer = studio.customerA.actor;
  const locked = await signInAs((await createUser({ email: "new-admin@example.com", role: "admin", name: "新管理员" })).id);
  const spare = await createUser({ email: "spare@example.com", role: "designer", name: "备用成员" });

  const running = await acceptedProject(studio);
  await quote.generateQuotePdf(running.quoteId);
  const [plan] = await addContract(admin, running.projectId, { fileIds: [await uploadVoucher(admin)] });
  const recordId = await pay(admin, plan!.id, "1000", { fileIds: [await uploadVoucher(admin)] });
  await finance.createInvoice(
    admin,
    finance.invoiceSchema.parse({ projectId: running.projectId, title: "某某置业", taxNumber: TAX, amount: "100" }),
    ip,
  );
  const [issued] = await getDb().select().from(invoices);
  await finance.issueInvoice(admin, { invoiceId: issued!.id, number: "26110000000000000001", issuedOn: "2026-01-06", fileIds: [await uploadVoucher(admin)] }, ip);

  // 一项等客户审核，一项已提出修改意见，一项还在准备
  const reviewing = await addDeliverable(designer, running.projectId);
  const version = await submitVersion(designer, reviewing);
  const commented = await addDeliverable(designer, running.projectId, { name: "西立面" });
  const old = await submitVersion(designer, commented, "第一稿", "#3a1e5f");
  await project.requestChanges(customer, { deliverableId: commented, versionId: old.versionId, comments: ["再暗一点"] }, ip);
  const [comment] = await getDb().select().from(revisionComments);
  await project.saveMilestone(
    admin,
    project.milestoneSchema.parse({ projectId: running.projectId, milestoneId: "", name: "方案", plannedOn: "", completedOn: "" }),
    ip,
  );
  const [milestone] = await getDb().select().from(projectMilestones).orderBy(desc(projectMilestones.createdAt)).limit(1);
  await project.postMessage(designer, { projectId: running.projectId, content: "内部留言", isInternal: true });
  await project.postMessage(designer, { projectId: running.projectId, content: "请看第一稿", isInternal: false });

  const evaluating = await submit(
    { email: customer.email, phone: PHONE, projectName: "评估中的项目" },
    { actor: customer },
  );
  await inquiry.transitionInquiry(
    admin,
    inquiry.transitionSchema.parse({ inquiryId: evaluating.id, version: 1, from: "new", to: "evaluating", assigneeId: designer.userId }),
  );
  const attachmentId = await uploadAttachment(customer, evaluating.id);
  const draftId = await draftQuote(studio, evaluating.id);
  const quoted = await evaluatingInquiry(studio);
  const sentId = await sentQuote(studio, quoted.id);

  await importWorks(admin.userId, designWork("matrix-work"));
  const [[work], [service], [faq]] = await Promise.all([
    getDb().select().from(works),
    getDb().select().from(services),
    getDb().insert(faqs).values({ question: "多久出图？", answer: "看规模。" }).returning(),
  ]);
  await createFailedDelivery("broken@example.com");
  const [delivery] = await getDb().select().from(notificationDeliveries).where(eq(notificationDeliveries.recipient, "broken@example.com"));
  const { rows: jobs } = await getDb().execute<{ id: string }>(sql`select id from pgboss.job where state = 'failed' limit 1`);
  const [customerNotice] = await getDb().select().from(notifications).where(eq(notifications.recipientId, customer.userId)).limit(1);
  const [contractFile] = await getDb().select().from(contractFiles);
  const [invoice] = await getDb().select().from(invoices);
  const [voucher] = await getDb().select().from(paymentVouchers);
  // 客户甲上传后还没有用到的文件
  const ownUpload = await inquiry.createAttachmentUpload(
    customer,
    inquiry.attachmentUploadSchema.parse({ inquiryId: evaluating.id, category: "drawing", name: "图纸.pdf", ...upload }),
  );
  return {
    actors: [customer, studio.customerB.actor, designer, studio.designerB.actor, admin, locked.actor] as const,
    studio,
    spare,
    running,
    planId: plan!.id,
    recordId,
    invoiceId: issued!.id,
    invoiceFileId: invoice!.fileId!,
    voucherId: voucher!.fileId,
    contractFileId: contractFile!.fileId,
    reviewing,
    version,
    commented,
    commentId: comment!.id,
    milestoneId: milestone!.id,
    evaluatingId: evaluating.id,
    attachmentId,
    draftId,
    sentId,
    quotedId: quoted.id,
    workId: work!.id,
    serviceId: service!.id,
    faqId: faq!.id,
    deliveryId: delivery!.id,
    jobId: jobs[0]!.id,
    noticeId: customerNotice!.id,
    ownUploadId: ownUpload.fileId,
  };
}
type World = Awaited<ReturnType<typeof buildWorld>>;

type Attempt = {
  who: string;
  /** 参数只要能走到权限判断之后即可：版本号故意写成过期的，允许的人会得到“已被别人修改”，不会改坏数据 */
  call: (actor: Actor, w: World) => unknown;
  /** 返回的内容里有这段文字才算看得到。用于按归属筛选、不会报错的查询 */
  sees?: (w: World) => string;
  label?: string;
  /** 被拒绝时的提示不是“不存在”的，写出提示里的文字 */
  refusal?: string;
};

const STAFF = "001110";
const ADMIN = "000010";
const OWNER = "100000";
const INVOLVED = "001010";
const EVERY_CUSTOMER = "110000";

const day = "2026-01-06";
const answer = (w: World) => ({ quoteId: w.sentId, version: STALE });
const ofProject = (w: World) => ({ projectId: w.running.projectId });
const ofInquiry = (w: World) => ({ inquiryId: w.evaluatingId, version: STALE });
const headersOf = ({ userId }: Actor, { studio }: World) =>
  Object.values(studio).find(({ actor }) => actor.userId === userId)?.headers ?? new Headers();
const profile = { contactName: "改名", company: null, contactPhone: null, customerType: null, city: null };
const download = (id: (w: World) => string) => (a: Actor, w: World) => file.createDownload(a, id(w), { mode: "attachment", ip });

const matrix: Record<string, Attempt | Attempt[]> = {
  // 询单
  "inquiry.getInquiry": [
    { who: STAFF, call: (a, w) => inquiry.getInquiry(a, w.evaluatingId) },
    { label: "联系方式", who: INVOLVED, call: (a, w) => inquiry.getInquiry(a, w.evaluatingId), sees: () => PHONE },
  ],
  "inquiry.getMyInquiry": { who: OWNER, call: (a, w) => inquiry.getMyInquiry(a, w.evaluatingId) },
  "inquiry.listMyInquiries": { who: OWNER, call: (a) => inquiry.listMyInquiries(a, 1), sees: (w) => w.evaluatingId },
  "inquiry.listInquiries": { who: STAFF, call: (a) => inquiry.listInquiries(a, inquiry.inquiryListSchema.parse({})), sees: (w) => w.evaluatingId },
  "inquiry.getInquiryBoard": { who: STAFF, call: (a) => inquiry.getInquiryBoard(a) },
  "inquiry.listCustomerInquiries": {
    who: ADMIN,
    call: (a, w) => inquiry.listCustomerInquiries(a, { id: w.actors[0].userId, email: w.actors[0].email }),
    sees: (w) => w.evaluatingId,
  },
  "inquiry.createInquiryForCustomer": {
    who: ADMIN,
    call: (a) => inquiry.createInquiryForCustomer(a, inquiry.staffInquirySchema.parse({ ...inquiryInput(), email: "" }), ip),
  },
  "inquiry.updateInquiry": { who: INVOLVED, call: (a, w) => inquiry.updateInquiry(a, inquiry.inquiryUpdateSchema.parse({ ...inquiryInput(), ...ofInquiry(w) }), ip) },
  // 当前负责人可以转给别人（10.2）
  "inquiry.assignInquiry": { who: INVOLVED, call: (a, w) => inquiry.assignInquiry(a, { ...ofInquiry(w), assigneeId: w.spare.id }, ip) },
  "inquiry.transitionInquiry": {
    who: INVOLVED,
    // 用当前的版本号。设计师乙看得到这条询单，只是不能处理，所以提示的是“不能这样变更”，不是“不存在”
    refusal: "当前状态不能这样变更",
    call: async (a, w) => {
      const { version, status: from } = await inquiryRow(w.evaluatingId);
      const input = { inquiryId: w.evaluatingId, version, from, to: from === "evaluating" ? "awaiting_info" : "evaluating", missingInfo: "图纸" };
      await inquiry.transitionInquiry(a, inquiry.transitionSchema.parse(input));
    },
  },
  "inquiry.addFollowUp": {
    who: INVOLVED,
    call: (a, w) => inquiry.addFollowUp(a, inquiry.followUpSchema.parse({ inquiryId: w.evaluatingId, method: "phone", content: "打过电话", nextFollowUpOn: "" })),
  },
  "inquiry.sendWorksStatement": { who: INVOLVED, call: (a, w) => inquiry.sendWorksStatement(a, w.evaluatingId, ip) },
  "inquiry.supplementInquiry": { who: OWNER, call: (a, w) => inquiry.supplementInquiry(a, { inquiryId: w.evaluatingId, message: "补充" }) },
  "inquiry.createAttachmentUpload": {
    who: "101010",
    call: (a, w) =>
      inquiry.createAttachmentUpload(a, inquiry.attachmentUploadSchema.parse({ inquiryId: w.evaluatingId, category: "drawing", name: `${a.userId}.pdf`, ...upload })),
  },

  // 报价
  "quote.getQuote": { who: STAFF, call: (a, w) => quote.getQuote(a, w.draftId) },
  "quote.getMyQuote": [
    { who: OWNER, call: (a, w) => quote.getMyQuote(a, w.sentId) },
    { label: "草稿", who: "000000", call: (a, w) => quote.getMyQuote(a, w.draftId) },
  ],
  "quote.listQuotes": { who: STAFF, call: (a) => quote.listQuotes(a, quote.quoteListSchema.parse({})), sees: (w) => w.draftId },
  "quote.listMyQuotes": [
    { who: OWNER, call: (a) => quote.listMyQuotes(a, 1), sees: (w) => w.sentId },
    { label: "草稿", who: "000000", call: (a) => quote.listMyQuotes(a, 1), sees: (w) => w.draftId },
  ],
  "quote.listAwaitingQuotes": { who: OWNER, call: (a) => quote.listAwaitingQuotes(a), sees: (w) => w.sentId },
  "quote.findMyLatestQuote": { who: OWNER, call: (a, w) => quote.findMyLatestQuote(a, w.quotedId), sees: (w) => w.sentId },
  "quote.listInquiryQuotes": { who: STAFF, call: (a, w) => quote.listInquiryQuotes(a, w.evaluatingId), sees: (w) => w.draftId },
  "quote.getQuoteBoard": { who: STAFF, call: (a) => quote.getQuoteBoard(a) },
  "quote.createQuoteDraft": { who: STAFF, call: (a, w) => quote.createQuoteDraft(a, w.quotedId) },
  "quote.saveQuoteDraft": { who: STAFF, call: (a, w) => quote.saveQuoteDraft(a, quote.quoteDraftSchema.parse({ ...quoteContent(), quoteId: w.draftId, version: STALE }), ip) },
  "quote.sendQuote": { who: ADMIN, call: (a, w) => quote.sendQuote(a, { quoteId: w.draftId, version: STALE }, ip) },
  // 设计师只能编辑草稿（10.3）
  "quote.voidQuoteDraft": { who: ADMIN, call: (a, w) => quote.voidQuoteDraft(a, { quoteId: w.draftId, version: STALE }, ip) },
  "quote.acceptQuote": { who: OWNER, call: (a, w) => quote.acceptQuote(a, answer(w), ip) },
  "quote.rejectQuote": { who: OWNER, call: (a, w) => quote.rejectQuote(a, { ...answer(w), reason: "" }, ip) },
  "quote.recordOfflineAnswer": {
    who: ADMIN,
    call: (a, w) => quote.recordOfflineAnswer(a, { ...answer(w), answer: "accepted", note: "电话答复", fileIds: [randomUUID()] }, ip),
  },

  // 项目与成果
  "project.getProject": { who: INVOLVED, call: (a, w) => project.getProject(a, w.running.projectId) },
  "project.listProjects": { who: INVOLVED, call: (a) => project.listProjects(a, project.projectListSchema.parse({})), sees: (w) => w.running.projectId },
  "project.getProjectBoard": { who: STAFF, call: (a) => project.getProjectBoard(a) },
  "project.getMyProject": { who: OWNER, call: (a, w) => project.getMyProject(a, w.running.projectId) },
  "project.listMyProjects": { who: OWNER, call: (a) => project.listMyProjects(a, 1), sees: (w) => w.running.projectId },
  "project.listAwaitingReviews": { who: OWNER, call: (a) => project.listAwaitingReviews(a), sees: (w) => w.reviewing },
  "project.getDeliverable": { who: INVOLVED, call: (a, w) => project.getDeliverable(a, w.reviewing) },
  "project.getMyDeliverable": { who: OWNER, call: (a, w) => project.getMyDeliverable(a, w.reviewing) },
  "project.listMessages": [
    { who: "101010", call: (a, w) => project.listMessages(a, w.running.projectId), sees: () => "请看第一稿" },
    { label: "内部留言", who: INVOLVED, call: (a, w) => project.listMessages(a, w.running.projectId), sees: () => "内部留言" },
  ],
  "project.postMessage": { who: "101010", call: (a, w) => project.postMessage(a, { ...ofProject(w), content: "收到", isInternal: false }) },
  "project.transitionProject": {
    who: ADMIN,
    call: (a, w) => project.transitionProject(a, { ...ofProject(w), version: STALE, from: "in_progress", to: "paused", reason: "停一停", settlementNote: "" }, ip),
  },
  "project.saveProjectPlan": {
    who: ADMIN,
    call: (a, w) => project.saveProjectPlan(a, { ...ofProject(w), version: STALE, name: "改名", plannedStartOn: null, plannedDeliveryOn: null } as never, ip),
  },
  "project.setProjectMember": { who: ADMIN, call: (a, w) => project.setProjectMember(a, { ...ofProject(w), userId: w.spare.id, role: "lighting" }, ip) },
  "project.removeProjectMember": { who: ADMIN, call: (a, w) => project.removeProjectMember(a, { ...ofProject(w), userId: w.spare.id }, ip) },
  "project.saveMilestone": {
    who: ADMIN,
    call: (a, w) => project.saveMilestone(a, project.milestoneSchema.parse({ ...ofProject(w), milestoneId: w.milestoneId, name: "方案确认", plannedOn: "", completedOn: "" }), ip),
  },
  "project.removeMilestone": { who: ADMIN, call: (a, w) => project.removeMilestone(a, { ...ofProject(w), milestoneId: w.milestoneId }, ip) },
  "project.createDeliverable": {
    who: INVOLVED,
    call: (a, w) => project.createDeliverable(a, project.deliverableCreationSchema.parse({ ...ofProject(w), name: "新成果", type: "rendering", milestoneId: "" }), ip),
  },
  "project.updateDeliverable": {
    who: INVOLVED,
    call: (a, w) => project.updateDeliverable(a, project.deliverableUpdateSchema.parse({ deliverableId: w.reviewing, name: "东立面", type: "rendering", milestoneId: "" }), ip),
  },
  // 已经提交过的成果不能删，允许的人会得到这个提示
  "project.deleteDeliverable": { who: INVOLVED, call: (a, w) => project.deleteDeliverable(a, { deliverableId: w.reviewing }, ip) },
  "project.createDeliverableUpload": {
    who: INVOLVED,
    call: (a, w) =>
      project.createDeliverableUpload(a, project.deliverableUploadSchema.parse({ deliverableId: w.commented, kind: "preview", name: `${a.userId}.jpg`, ...upload })),
  },
  "project.removeDeliverableFile": { who: INVOLVED, call: (a, w) => project.removeDeliverableFile(a, { deliverableId: w.reviewing, fileId: w.version.previewId }) },
  "project.submitDeliverable": { who: INVOLVED, call: (a, w) => project.submitDeliverable(a, { deliverableId: w.reviewing, note: "再交一次" }, ip) },
  "project.resolveComment": { who: INVOLVED, call: (a, w) => project.resolveComment(a, { commentId: w.commentId, resolution: "已调暗" }) },
  "project.requestChanges": { who: OWNER, call: (a, w) => project.requestChanges(a, { deliverableId: w.reviewing, versionId: w.version.finalId, comments: ["改"] }, ip) },
  "project.recordOfflineReview": {
    who: ADMIN,
    call: (a, w) =>
      project.recordOfflineReview(
        a,
        { deliverableId: w.reviewing, versionId: w.version.versionId, conclusion: "changes_requested", comments: ["改"], note: "微信", fileIds: [randomUUID()] },
        ip,
      ),
  },
  "project.grantRevisions": { who: ADMIN, call: (a, w) => project.grantRevisions(a, { deliverableId: w.reviewing, count: 1, reason: "老客户" }, ip) },
  "project.reopenDeliverable": { who: ADMIN, call: (a, w) => project.reopenDeliverable(a, { deliverableId: w.reviewing, reason: "重做" }, ip) },
  "project.approveDeliverable": { who: OWNER, call: (a, w) => project.approveDeliverable(a, { deliverableId: w.reviewing, versionId: w.version.versionId }, ip) },

  // 合同、收款、正式版放行
  "finance.getProjectFinance": { who: ADMIN, call: (a, w) => finance.getProjectFinance(a, w.running.projectId) },
  "finance.getMyProjectFinance": { who: OWNER, call: (a, w) => finance.getMyProjectFinance(a, w.running.projectId) },
  "finance.getReceivables": { who: ADMIN, call: (a) => finance.getReceivables(a) },
  "finance.listPayments": { who: ADMIN, call: (a) => finance.listPayments(a, finance.paymentListSchema.parse({})) },
  "finance.getMyInvoiceProfile": { who: EVERY_CUSTOMER, call: (a) => finance.getMyInvoiceProfile(a) },
  "finance.saveMyInvoiceProfile": { who: EVERY_CUSTOMER, call: (a) => finance.saveMyInvoiceProfile(a, finance.invoiceProfileSchema.parse({ title: "某某置业", taxNumber: TAX, email: "piao@example.com" }), ip) },
  "finance.saveContract": { who: ADMIN, call: (a, w) => finance.saveContract(a, contractInput(w.running.projectId, { version: STALE }), ip) },
  "finance.recordPayment": {
    who: ADMIN,
    call: (a, w) => finance.recordPayment(a, finance.paymentSchema.parse({ planId: w.planId, amount: "1", receivedOn: day, payer: "某某", recordId: randomUUID() }), ip),
  },
  "finance.reversePayment": { who: ADMIN, call: (a, w) => finance.reversePayment(a, { recordId: w.recordId, reason: "录错" }, ip) },
  "finance.createInvoice": {
    who: ADMIN,
    call: (a, w) => finance.createInvoice(a, finance.invoiceSchema.parse({ ...ofProject(w), title: "某某置业", taxNumber: TAX, amount: "1" }), ip),
  },
  "finance.issueInvoice": { who: ADMIN, call: (a, w) => finance.issueInvoice(a, { invoiceId: w.invoiceId, number: "1", issuedOn: day, fileIds: [randomUUID()] }, ip) },
  "project.getFinalAccess": { who: ADMIN, call: (a, w) => project.getFinalAccess(a, w.running.projectId) },
  "project.releaseFinals": { who: ADMIN, call: (a, w) => project.releaseFinals(a, { ...ofProject(w), reason: "老客户", until: null }, ip) },
  "project.revokeRelease": { who: ADMIN, call: (a, w) => project.revokeRelease(a, ofProject(w), ip) },

  // 文件：每一种都由六个人下载一次
  "file.createDownload": [
    { label: "询单附件", who: "101110", call: download((w) => w.attachmentId) },
    { label: "报价单 PDF（别处生成）", who: "101110", call: async (a, w) => file.createDownload(a, (await quoteRow(w.running.quoteId)).pdfFileId!, { mode: "inline", ip }) },
    { label: "成果预览版", who: "101010", call: download((w) => w.version.previewId) },
    { label: "成果正式版（没有确认、没有结清）", who: "101010", call: download((w) => w.version.finalId) },
    { label: "合同扫描件", who: "100010", call: download((w) => w.contractFileId) },
    { label: "发票", who: "100010", call: download((w) => w.invoiceFileId) },
    { label: "收款凭证", who: ADMIN, call: download((w) => w.voucherId) },
  ],
  "file.createThumbnail": { who: "101010", call: (a, w) => file.createThumbnail(a, w.version.previewId) },
  "file.createUpload": [
    { label: "合同与凭证", who: ADMIN, call: (a) => file.createUpload(a, file.createUploadSchema.parse({ scene: "contractVoucher", draftId: randomUUID(), name: "合同.pdf", ...upload })) },
    { label: "作品图片", who: ADMIN, call: (a) => file.createUpload(a, file.createUploadSchema.parse({ scene: "workAsset", draftId: randomUUID(), name: "夜景.jpg", ...upload })) },
  ],
  // 只认上传人本人，管理员也不能续别人的上传
  "file.getFileStates": { who: OWNER, call: (a, w) => file.getFileStates(a, [w.ownUploadId]), sees: () => "status" },
  "file.renewUpload": { who: OWNER, call: (a, w) => file.renewUpload(a, w.ownUploadId) },
  "file.completeUpload": { who: OWNER, call: (a, w) => file.completeUpload(a, w.ownUploadId) },
  "file.removeUpload": { who: OWNER, call: (a, w) => file.removeUpload(a, w.ownUploadId, inquiry.releaseAttachment) },
  "file.listFiles": { who: ADMIN, call: (a) => file.listFiles(a, file.fileListSchema.parse({})) },
  "file.deleteFile": { who: ADMIN, call: (a, w) => file.deleteFile(a, w.contractFileId, ip) },
  "inquiry.removeAttachment": { who: ADMIN, call: (a, w) => inquiry.removeAttachment(a, { inquiryId: w.evaluatingId, fileId: w.attachmentId }, ip) },
  "finance.voidInvoice": { who: ADMIN, call: (a, w) => finance.voidInvoice(a, { invoiceId: w.invoiceId, reason: "抬头错了" }, ip) },
  "finance.removeContractFile": { who: ADMIN, call: (a, w) => finance.removeContractFile(a, { ...ofProject(w), fileId: w.contractFileId }, ip) },

  // 内容与设置
  "content.listManagedWorks": { who: ADMIN, call: (a) => content.listManagedWorks(a) },
  "content.getManagedWork": { who: ADMIN, call: (a, w) => content.getManagedWork(a, w.workId) },
  "content.previewWork": { who: ADMIN, call: (a, w) => content.previewWork(a, w.workId) },
  "content.saveWorkInfo": { who: ADMIN, call: (a, w) => content.saveWorkInfo(a, { work: { workId: w.workId, version: STALE } } as never, ip) },
  "content.saveWorkAssets": { who: ADMIN, call: (a, w) => content.saveWorkAssets(a, { workId: w.workId, version: STALE, assets: [], brochureFileId: null }, ip) },
  "content.saveWorkAuthorizations": { who: ADMIN, call: (a, w) => content.saveWorkAuthorizations(a, { workId: w.workId, version: STALE, authorizations: [] }, ip) },
  "content.addWorkScore": { who: ADMIN, call: (a, w) => content.addWorkScore(a, { workId: w.workId, version: STALE, score: {} } as never, ip) },
  "content.setWorkPublished": { who: ADMIN, call: (a, w) => content.setWorkPublished(a, { workId: w.workId, version: STALE, publish: false }, ip) },
  "content.listManagedServices": { who: ADMIN, call: (a) => content.listManagedServices(a) },
  "content.getManagedService": { who: ADMIN, call: (a, w) => content.getManagedService(a, w.serviceId) },
  "content.saveService": { who: ADMIN, call: (a, w) => content.saveService(a, { serviceId: w.serviceId, revision: "旧" } as never, ip) },
  "content.listManagedFaqs": { who: ADMIN, call: (a) => content.listManagedFaqs(a) },
  "content.saveFaq": { who: ADMIN, call: (a, w) => content.saveFaq(a, { faqId: w.faqId, revision: "旧", question: "?", answer: "!", sortOrder: 1, isPublished: true }, ip) },
  "content.deleteFaq": { who: ADMIN, call: (a, w) => content.deleteFaq(a, w.faqId, ip) },
  "content.getManagedSettings": { who: ADMIN, call: (a) => content.getManagedSettings(a) },
  "content.saveSettings": { who: ADMIN, call: (a) => content.saveSettings(a, content.settingGroups[0]!, { revision: "旧" }, ip) },

  // 成员、客户档案、审计、后台任务、看板
  "identity.listMembers": { who: ADMIN, call: (a) => identity.listMembers(a) },
  "identity.createMember": { who: ADMIN, call: (a) => identity.createMember(a, { name: "新人", email: "someone@example.com", role: "designer" }, ip) },
  "identity.resendPasswordLink": { who: ADMIN, call: (a, w) => identity.resendPasswordLink(a, w.spare.id, ip) },
  "identity.resetMemberTwoFactor": { who: ADMIN, call: (a, w) => identity.resetMemberTwoFactor(a, w.spare.id, ip) },
  "identity.disableMember": { who: ADMIN, call: (a, w) => identity.disableMember(a, w.spare.id, ip) },
  "identity.restoreMember": { who: ADMIN, call: (a, w) => identity.restoreMember(a, w.spare.id, ip) },
  "identity.listCustomers": { who: ADMIN, call: (a) => identity.listCustomers(a, identity.customerListSchema.parse({})) },
  "identity.getCustomerRecord": { who: ADMIN, call: (a, w) => identity.getCustomerRecord(a, w.actors[0].userId) },
  "identity.updateCustomerRecord": {
    who: ADMIN,
    call: (a, w) => identity.updateCustomerRecord(a, { ...profile, customerId: w.actors[0].userId, revision: "旧", source: "website", internalNote: null } as never, ip),
  },
  "identity.getCustomerProfile": { who: "100010", call: (a, w) => identity.getCustomerProfile(a, w.actors[0].userId) },
  "identity.updateCustomerProfile": { who: "100010", call: (a, w) => identity.updateCustomerProfile(a, w.actors[0].userId, profile, ip) },
  "identity.requestEmailChange": { who: EVERY_CUSTOMER, call: (a) => identity.requestEmailChange(a, `new-${a.email}`, ip) },
  "identity.confirmEmailChange": { who: EVERY_CUSTOMER, call: (a, w) => identity.confirmEmailChange(a, { email: `new-${a.email}`, code: "000000" }, headersOf(a, w), ip) },
  "operation.listAuditLogs": { who: ADMIN, call: (a) => operation.listAuditLogs(a, operation.auditListSchema.parse({})) },
  "operation.getJobOverview": { who: ADMIN, call: (a) => operation.getJobOverview(a, operation.jobListSchema.parse({})) },
  "operation.retryJob": { who: ADMIN, call: (a, w) => operation.retryJob(a, w.jobId, ip) },
  "notification.listTroubledDeliveries": { who: ADMIN, call: (a) => notification.listTroubledDeliveries(a, 1) },
  "notification.listMailTroubles": { who: ADMIN, call: (a) => notification.listMailTroubles(a) },
  "notification.resendDelivery": { who: ADMIN, call: (a, w) => notification.resendDelivery(a, w.deliveryId, ip) },
  "notification.listInbox": { who: OWNER, call: (a) => notification.listInbox(a, 1), sees: (w) => w.noticeId },
  "dashboard.getDashboard": { who: ADMIN, call: (a) => dashboard.getDashboard(a) },
  "dashboard.exportReport": (["inquiries", "projects", "payments"] as const).map((kind) => ({
    label: dashboard.exportKinds[kind],
    who: ADMIN,
    call: (a: Actor) => dashboard.exportReport(a, dashboard.exportSchema.parse({ kind }), ip),
  })),

  // 个人信息。客户甲有没结束的项目，允许的人会得到这个提示
  "privacy.exportPersonalData": { who: EVERY_CUSTOMER, call: (a) => privacy.exportPersonalData(a, ip) },
  "privacy.closeAccount": { who: "100010", call: (a, w) => privacy.closeAccount(a, { customerId: w.actors[0].userId, confirmation: w.actors[0].email }, ip) },
};

/** 页面用到、但不按角色区分的函数，写明为什么不在表里。 */
const notRestricted: Record<string, string> = {
  "content.getHomeWorks content.getSiteSettings content.getWork content.listFaqs content.listPublicWorkSlugs content.listServices content.listWorkFacets content.listWorks":
    "官网公开内容，访客可看",
  "content.getWorksStatement": "作品说明全文，本来就公开给客户",
  "identity.requestLoginCode identity.signInWithCode identity.signInStaff identity.verifySecondFactor identity.setStaffPassword identity.signOut identity.getActor":
    "登录本身，凭验证码、密码或会话",
  "identity.startTwoFactorSetup identity.confirmTwoFactorSetup": "员工给自己开启两步验证，见 staff-login 测试",
  "identity.listStaff": "只返回姓名，由已检查权限的后台页面调用",
  "inquiry.submitInquiry inquiry.permitHolderOf inquiry.readPermit inquiry.releaseAttachment": "访客提交需求，凭当次的许可，见 inquiries 测试",
  "project.releaseDeliverableFile": "removeUpload 的回调，权限由 removeUpload 检查",
  "notification.markRead": "只改自己的通知，条件里带用户编号，见下面单独一条",
  "notification.sendTestNotification": "组件展示页，正式环境关闭",
  "identity.authorize identity.can identity.scopeOf identity.needsTwoFactorSetup identity.safeReturnPath": "判断本身",
  "audit.auditObjectLabels content.settingGroups content.settingSchemas dashboard.conversionOf dashboard.definitions dashboard.exportKinds file.formatBytes file.uploadableScenes inquiry.isOpen quote.compareQuotes":
    "常量和纯计算，不读数据库",
};

type Outcome = { granted: boolean | null; detail: string };
async function attempt({ call, sees, refusal }: Attempt, actor: Actor, world: World): Promise<Outcome> {
  try {
    const result = await call(actor, world);
    if (!sees) return { granted: true, detail: "成功" };
    const granted = (JSON.stringify(result) ?? "").includes(sees(world));
    return { granted, detail: granted ? "看得到" : "看不到" };
  } catch (error) {
    // 只有“不存在”算拒绝；其他提示说明已经过了权限这一关。程序错误两边都不算，直接报出来
    if (!(error instanceof AppError)) return { granted: null, detail: `程序错误：${String(error).slice(0, 200)}` };
    const refused = error.kind === "not_found" || (refusal && error.message.includes(refusal));
    return { granted: !refused, detail: error.message };
  }
}

/**
 * 每张业务表全部内容的摘要，用来证明被拒绝的操作什么都没改。
 * 限流计数除外：发留言先占用发送人自己的次数再判断权限，反复试探也会被限制。
 */
async function digest(): Promise<Record<string, string>> {
  const { rows } = await getDb().execute<{ name: string }>(
    sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'rate_limits' order by 1`,
  );
  const result: Record<string, string> = {};
  for (const { name } of rows) {
    const { rows: found } = await getDb().execute<{ hash: string }>(
      sql`select coalesce(md5(string_agg(t::text, '|' order by t::text)), '') as hash from ${sql.identifier(name)} t`,
    );
    result[name] = found[0]!.hash;
  }
  return result;
}

const entries = Object.entries(matrix).flatMap(([name, value]) =>
  (Array.isArray(value) ? value : [value]).map((item) => ({ name: item.label ? `${name}（${item.label}）` : name, item })),
);

let world: World;
beforeAll(async () => {
  await startMail();
  await cosServer.start();
  await cosServer.reset();
  await resetDatabase();
  await seedBaseData(getDb());
  world = await buildWorld();
}, 60_000);
afterAll(async () => {
  await mailServer.stop();
  await cosServer.stop();
  await closeBoss();
  await closeDb();
});

describe("四种角色逐一尝试全部受限操作和文件（R8-T7）", () => {
  it("页面、操作和接口用到的业务函数，每一个都在表里或写明了理由", () => {
    const used = new Set<string>();
    for (const path of globSync("src/app/**/*.{ts,tsx}")) {
      for (const [, names, module] of readFileSync(path, "utf8").matchAll(/import \{([^}]*)\} from "@\/modules\/(\w+)"/g)) {
        for (const name of names!.split(",").map((text) => text.trim())) {
          if (name && !name.startsWith("type ") && !/Schema$|^[A-Z]/.test(name)) used.add(`${module}.${name}`);
        }
      }
    }
    const covered = [...Object.keys(matrix), ...Object.keys(notRestricted).flatMap((names) => names.split(" "))];
    expect([...used].sort()).toEqual(covered.sort());
  });

  it("被拒绝的人得到“不存在”，数据库里一行都没有变", async () => {
    const before = await digest();
    const wrong: string[] = [];
    for (const { name, item } of entries) {
      for (const [index, person] of people.entries()) {
        if (item.who[index] === "1") continue;
        const { granted, detail } = await attempt(item, world.actors[index]!, world);
        if (granted !== false) wrong.push(`${name}：${person}不应允许（${detail}）`);
      }
    }
    expect(wrong).toEqual([]);
    expect(await digest()).toEqual(before);
  });

  it("允许的人都能操作", async () => {
    const wrong: string[] = [];
    for (const { name, item } of entries) {
      for (const [index, person] of people.entries()) {
        if (item.who[index] !== "1") continue;
        const { granted, detail } = await attempt(item, world.actors[index]!, world);
        if (granted !== true) wrong.push(`${name}：${person}应当允许（${detail}）`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("只能把自己的通知标为已读", async () => {
    const read = async () =>
      (await getDb().select().from(notifications).where(eq(notifications.id, world.noticeId)))[0]!.readAt;
    const [owner, ...others] = world.actors;
    for (const actor of others) await notification.markRead(actor, world.noticeId);
    expect(await read()).toBeNull();
    await notification.markRead(owner, world.noticeId);
    expect(await read()).not.toBeNull();
  });
});
