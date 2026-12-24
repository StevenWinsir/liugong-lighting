"use server";

import { refresh } from "next/cache";
import { acceptQuote, quoteActionSchema, quoteRejectSchema, rejectQuote } from "@/modules/quote";
import { runAction } from "../../_data/action";
import { requireCustomer } from "../../_data/session";

export async function acceptQuoteAction(input: unknown) {
  return runAction(quoteActionSchema, input, async (quote, { ip }) => {
    await acceptQuote(await requireCustomer(), quote, ip);
    refresh();
    return null;
  });
}

export async function rejectQuoteAction(input: unknown) {
  return runAction(quoteRejectSchema, input, async (quote, { ip }) => {
    await rejectQuote(await requireCustomer(), quote, ip);
    refresh();
    return null;
  });
}
