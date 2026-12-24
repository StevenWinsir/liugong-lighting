"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import {
  createQuoteDraft,
  offlineAnswerSchema,
  quoteActionSchema,
  quoteDraftSchema,
  recordOfflineAnswer,
  saveQuoteDraft,
  sendQuote,
  voidQuoteDraft,
} from "@/modules/quote";
import { runAction } from "../../_data/action";
import { requireStaff } from "../../_data/session";

// 权限由业务函数检查，见 src/modules/quote。

export async function createQuoteAction(input: unknown) {
  return runAction(z.object({ inquiryId: z.uuid() }), input, async ({ inquiryId }) =>
    createQuoteDraft(await requireStaff(), inquiryId),
  );
}

export async function saveQuoteAction(input: unknown) {
  return runAction(quoteDraftSchema, input, async (draft, { ip }) => {
    await saveQuoteDraft(await requireStaff(), draft, ip);
    return null;
  });
}

export async function sendQuoteAction(input: unknown) {
  return runAction(quoteActionSchema, input, async (quote, { ip }) => {
    await sendQuote(await requireStaff(), quote, ip);
    refresh();
    return null;
  });
}

export async function voidQuoteAction(input: unknown) {
  return runAction(quoteActionSchema, input, async (quote, { ip }) => {
    await voidQuoteDraft(await requireStaff(), quote, ip);
    refresh();
    return null;
  });
}

export async function offlineAnswerAction(input: unknown) {
  return runAction(offlineAnswerSchema, input, async (answer, { ip }) => {
    await recordOfflineAnswer(await requireStaff(), answer, ip);
    refresh();
    return null;
  });
}
