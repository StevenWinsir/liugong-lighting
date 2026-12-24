import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { deliverables, deliverableVersions, projects, quotes } from "@/db/schema";
import { completeUpload, createUpload, createUploadSchema, processFile } from "@/modules/file";
import type { Actor } from "@/modules/identity";
import {
  createDeliverable,
  createDeliverableUpload,
  deliverableCreationSchema,
  deliverableUploadSchema,
  prepareReviewCopies,
  submitDeliverable,
  transitionProject,
  type ProjectStatus,
} from "@/modules/project";
import { acceptQuote, createQuoteDraft, quoteDraftSchema, saveQuoteDraft, sendQuote } from "@/modules/quote";
import { getDb } from "@/server/db";
import { uploadWith } from "./cos";
import type { createStudio } from "./factory";
import { moveTo, saveSetting, submit } from "./inquiries";
import { samples } from "./samples";

type Studio = Awaited<ReturnType<typeof createStudio>>;
export const ip = "203.0.113.10";
export const STATEMENT = "网站所展示的作品分为实际项目和自主设计两类，详情页的“作品类型”一栏已注明。";

export const quoteRow = async (id: string) =>
  (await getDb().select().from(quotes).where(eq(quotes.id, id)))[0]!;
export const projectRow = async (id: string) =>
  (await getDb().select().from(projects).where(eq(projects.id, id)))[0]!;
export const deliverableRow = async (id: string) =>
  (await getDb().select().from(deliverables).where(eq(deliverables.id, id)))[0]!;

/** 客户甲提交、设计师甲负责、正在评估的询单。 */
export async function evaluatingInquiry(studio: Studio, owner: Actor | null = studio.customerA.actor) {
  const inquiry = await submit(owner ? { email: owner.email } : {}, { actor: owner });
  await moveTo(studio.admin.actor, inquiry.id, "evaluating", { assigneeId: studio.designerA.actor.userId });
  return inquiry;
}

/** 编辑页会提交的内容，金额都是文字。 */
export const quoteContent = (overrides: Record<string, unknown> = {}) => ({
  title: "某某大桥泛光照明",
  recipient: "李工",
  items: [
    { name: "灯光方案与效果图", description: "日景、夜景各两张", quantity: "2.5", unit: "张", unitPrice: "1234.56" },
    { name: "施工图深化", description: "", quantity: "1", unit: "项", unitPrice: "8000" },
  ],
  discount: "86.4",
  taxRate: "6",
  paymentMilestones: [
    { name: "签约", percent: 40 },
    { name: "方案确认", percent: 30 },
    { name: "交付前", percent: 30 },
  ],
  includedRevisions: 3,
  validDays: 15,
  schedule: "首笔款到账后 20 个工作日",
  notes: "不含灯具采购。",
  internalNote: "内部备注：最低可以让到九折",
  ...overrides,
});

/** 新建一版草稿并填好。 */
export async function draftQuote(studio: Studio, inquiryId: string, overrides: Record<string, unknown> = {}) {
  const { quoteId } = await createQuoteDraft(studio.designerA.actor, inquiryId);
  const { version } = await quoteRow(quoteId);
  const input = quoteDraftSchema.parse({ ...quoteContent(overrides), quoteId, version });
  await saveQuoteDraft(studio.designerA.actor, input, ip);
  return quoteId;
}

export async function send(studio: Studio, quoteId: string) {
  const { version } = await quoteRow(quoteId);
  await sendQuote(studio.admin.actor, { quoteId, version }, ip);
}

/** 新建并发出一版报价。 */
export async function sentQuote(studio: Studio, inquiryId: string, overrides: Record<string, unknown> = {}) {
  await saveSetting("works", "statement", STATEMENT);
  const quoteId = await draftQuote(studio, inquiryId, overrides);
  await send(studio, quoteId);
  return quoteId;
}

/** 客户接受报价后的项目，默认已启动。 */
export async function acceptedProject(
  studio: Studio,
  { start = true, quote = {}, owner = studio.customerA.actor }: { start?: boolean; quote?: Record<string, unknown>; owner?: Actor } = {},
) {
  const inquiry = await evaluatingInquiry(studio, owner);
  const quoteId = await sentQuote(studio, inquiry.id, quote);
  const { version } = await quoteRow(quoteId);
  const { projectId } = await acceptQuote(owner, { quoteId, version }, ip);
  if (start) await moveProject(studio, projectId, "in_progress", { reason: "老客户，先开工" });
  return { inquiryId: inquiry.id, quoteId, projectId };
}

export async function moveProject(
  { admin }: Studio,
  projectId: string,
  to: ProjectStatus,
  { reason = "", settlementNote = "" } = {},
) {
  const { version, status } = await projectRow(projectId);
  await transitionProject(admin.actor, { projectId, version, from: status, to, reason, settlementNote }, ip);
}

export async function addDeliverable(actor: Actor, projectId: string, overrides: Record<string, unknown> = {}) {
  const input = deliverableCreationSchema.parse({
    projectId,
    name: "东立面效果图",
    type: "rendering",
    milestoneId: "",
    ...overrides,
  });
  return (await createDeliverable(actor, input, ip)).deliverableId;
}

/** 按浏览器的步骤上传一个文件：申请、传到存储、通知完成、校验。 */
export async function uploadDeliverableFile(
  actor: Actor,
  deliverableId: string,
  kind: "preview" | "final",
  { name, body }: { name: string; body: Buffer },
) {
  const input = { deliverableId, kind, name, size: body.length, modifiedAt: 1 };
  const ticket = await createDeliverableUpload(actor, deliverableUploadSchema.parse(input));
  await uploadWith(ticket, body);
  await completeUpload(actor, ticket.fileId);
  await processFile(ticket.fileId);
  return ticket.fileId;
}

export const picture = (color = "#1e3a5f", width = 1600, height = 900): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer();

/** 上传一张预览图和一个 CAD，并提交审核。copies 为 false 时停在审核稿还没有生成的时候。 */
export async function submitVersion(
  actor: Actor,
  deliverableId: string,
  note = "第一稿",
  color?: string,
  { copies = true } = {},
) {
  const previewId = await uploadDeliverableFile(actor, deliverableId, "preview", { name: "东立面.jpg", body: await picture(color) });
  const finalId = await uploadDeliverableFile(actor, deliverableId, "final", {
    name: "东立面.dwg",
    body: Buffer.concat([samples.dwg!, Buffer.from(randomUUID())]),
  });
  await submitDeliverable(actor, { deliverableId, note }, ip);
  const versionId = await latestVersionId(deliverableId);
  if (copies) await prepareReviewCopies(versionId);
  return { previewId, finalId, versionId };
}

export async function latestVersionId(deliverableId: string) {
  const rows = await getDb()
    .select({ id: deliverableVersions.id, number: deliverableVersions.versionNumber })
    .from(deliverableVersions)
    .where(eq(deliverableVersions.deliverableId, deliverableId));
  return rows.sort((a, b) => b.number - a.number)[0]!.id;
}

/** 管理员上传一份线下确认的凭证。 */
export async function uploadVoucher(actor: Actor): Promise<string> {
  const body = await picture("#ffffff", 600, 800);
  const ticket = await createUpload(
    actor,
    createUploadSchema.parse({
      scene: "contractVoucher",
      draftId: randomUUID(),
      name: "签字确认.jpg",
      size: body.length,
      modifiedAt: 1,
    }),
  );
  await uploadWith(ticket, body);
  await completeUpload(actor, ticket.fileId);
  await processFile(ticket.fileId);
  return ticket.fileId;
}
