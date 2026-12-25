"use server";

import { closeAccount, closeAccountSchema } from "@/modules/privacy";
import { runAction } from "../../../_data/action";
import { requireCustomer } from "../../../_data/session";

export async function closeAccountAction(input: unknown) {
  return runAction(closeAccountSchema, input, async (request, { ip }) => {
    await closeAccount(await requireCustomer(), request, ip);
    return null;
  });
}
