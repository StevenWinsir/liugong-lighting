"use server";

import { refresh } from "next/cache";
import { customerRecordSchema, updateCustomerRecord } from "@/modules/identity";
import { runAction } from "../../../_data/action";
import { requireStaff } from "../../../_data/session";

export async function updateCustomerAction(input: unknown) {
  return runAction(customerRecordSchema, input, async (record, { ip }) => {
    await updateCustomerRecord(await requireStaff(), record, ip);
    refresh();
    return null;
  });
}
