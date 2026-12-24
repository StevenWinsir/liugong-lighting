import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { inquiries, siteSettings } from "@/db/schema";
import { completeUpload, processFile } from "@/modules/file";
import type { Actor } from "@/modules/identity";
import {
  attachmentUploadSchema,
  createAttachmentUpload,
  readPermit,
  submissionSchema,
  submitInquiry,
  transitionInquiry,
  transitionSchema,
  type InquiryStatus,
} from "@/modules/inquiry";
import { getDb } from "@/server/db";
import { uploadWith } from "./cos";
import { photo } from "./samples";

/** 一份填好的需求。每次的提交编号和联系人不同，不会被当成重复提交。 */
export const inquiryInput = (overrides: Record<string, unknown> = {}) => ({
  buildingType: "bridge",
  city: "杭州",
  projectName: "某某大桥",
  height: "unknown",
  area: "",
  services: ["concept_rendering", "construction_drawing"],
  budgetRange: "undecided",
  expectedDate: "",
  description: "希望突出拱肋。",
  contactName: `李工${randomUUID().slice(0, 4)}`,
  email: "visitor@example.com",
  phone: "13800138000",
  consent: true,
  submissionKey: randomUUID(),
  sourcePage: "/works",
  website: "",
  elapsedMs: 60_000,
  ...overrides,
});

export const uniqueIp = () => `198.51.100.${Math.floor(Math.random() * 250) + 1}`;

/** 提交一条需求，返回询单和上传许可。 */
export async function submit(
  overrides: Record<string, unknown> = {},
  { actor = null, ip = uniqueIp() }: { actor?: Actor | null; ip?: string } = {},
) {
  const result = await submitInquiry(actor, submissionSchema.parse(inquiryInput(overrides)), ip);
  if (result.state !== "submitted") throw new Error("要求先验证邮箱");
  const permitted = await readPermit(result.permit);
  return { id: permitted!.inquiryId, number: permitted!.number, permit: result.permit };
}

export async function inquiryRow(id: string) {
  const [row] = await getDb().select().from(inquiries).where(eq(inquiries.id, id));
  return row!;
}

/** 按当前版本号变更状态。 */
export async function moveTo(actor: Actor, id: string, to: InquiryStatus, extra: Record<string, unknown> = {}) {
  const { status, version } = await inquiryRow(id);
  await transitionInquiry(actor, transitionSchema.parse({ inquiryId: id, version, from: status, to, ...extra }));
}

/** 按浏览器的步骤给询单上传一张现场照片。 */
export async function uploadAttachment(uploader: Parameters<typeof createAttachmentUpload>[0], inquiryId: string, name = "现场.jpg") {
  const body = await photo();
  const input = { inquiryId, category: "site_photo", name, size: body.length, modifiedAt: 1_700_000_000_000 };
  const ticket = await createAttachmentUpload(uploader, attachmentUploadSchema.parse(input));
  await uploadWith(ticket, body);
  await completeUpload(uploader, ticket.fileId);
  await processFile(ticket.fileId);
  return ticket.fileId;
}

export async function saveSetting(group: string, key: string, value: unknown) {
  await getDb()
    .insert(siteSettings)
    .values({ group, key, value })
    .onConflictDoUpdate({ target: [siteSettings.group, siteSettings.key], set: { value } });
}
