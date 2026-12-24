"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import {
  addFollowUp,
  assignInquiry,
  assignmentSchema,
  createInquiryForCustomer,
  followUpSchema,
  inquiryIdSchema,
  inquiryUpdateSchema,
  removeAttachment,
  sendWorksStatement,
  staffInquirySchema,
  transitionInquiry,
  transitionSchema,
  updateInquiry,
} from "@/modules/inquiry";
import { runAction } from "../../_data/action";
import { requireStaff } from "../../_data/session";

// 权限由业务函数检查，见 src/modules/inquiry。

export async function createInquiryAction(input: unknown) {
  return runAction(staffInquirySchema, input, async (content, { ip }) => {
    const { id } = await createInquiryForCustomer(await requireStaff(), content, ip);
    return { id };
  });
}

export async function updateInquiryAction(input: unknown) {
  return runAction(inquiryUpdateSchema, input, async (update, { ip }) => {
    await updateInquiry(await requireStaff(), update, ip);
    return { id: update.inquiryId };
  });
}

export async function transitionInquiryAction(input: unknown) {
  return runAction(transitionSchema, input, async (transition) => {
    await transitionInquiry(await requireStaff(), transition);
    refresh();
    return null;
  });
}

export async function assignInquiryAction(input: unknown) {
  return runAction(assignmentSchema, input, async (assignment, { ip }) => {
    await assignInquiry(await requireStaff(), assignment, ip);
    refresh();
    return null;
  });
}

export async function addFollowUpAction(input: unknown) {
  return runAction(followUpSchema, input, async (followUp) => {
    await addFollowUp(await requireStaff(), followUp);
    refresh();
    return null;
  });
}

export async function sendStatementAction(input: unknown) {
  return runAction(inquiryIdSchema, input, async ({ inquiryId }, { ip }) => {
    await sendWorksStatement(await requireStaff(), inquiryId, ip);
    refresh();
    return null;
  });
}

const attachmentSchema = inquiryIdSchema.extend({ fileId: z.uuid() });

export async function removeAttachmentAction(input: unknown) {
  return runAction(attachmentSchema, input, async (attachment, { ip }) => {
    await removeAttachment(await requireStaff(), attachment, ip);
    refresh();
    return null;
  });
}
