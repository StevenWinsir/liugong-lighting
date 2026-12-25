"use server";

import { refresh } from "next/cache";
import { customerRecordSchema, updateCustomerRecord } from "@/modules/identity";
import { closeAccount, closeAccountSchema } from "@/modules/privacy";
import { runAction } from "../../../_data/action";
import { requireStaff } from "../../../_data/session";

export async function updateCustomerAction(input: unknown) {
  return runAction(customerRecordSchema, input, async (record, { ip }) => {
    await updateCustomerRecord(await requireStaff(), record, ip);
    refresh();
    return null;
  });
}

/** 客户来电来信要求注销时，由管理员代办。先核实是客户本人。 */
export async function closeCustomerAction(input: unknown) {
  return runAction(closeAccountSchema, input, async (request, { ip }) => {
    await closeAccount(await requireStaff(), request, ip);
    return null;
  });
}
