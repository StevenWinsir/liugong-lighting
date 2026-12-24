"use server";

import { refresh } from "next/cache";
import { supplementInquiry, supplementSchema } from "@/modules/inquiry";
import { runAction } from "../../../_data/action";
import { requireCustomer } from "../../../_data/session";

export async function supplementAction(input: unknown) {
  return runAction(supplementSchema, input, async (supplement) => {
    await supplementInquiry(await requireCustomer(), supplement);
    refresh();
    return null;
  });
}
