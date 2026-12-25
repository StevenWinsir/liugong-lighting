"use server";

import { refresh } from "next/cache";
import { invoiceProfileSchema, saveMyInvoiceProfile } from "@/modules/finance";
import {
  confirmEmailChange,
  emailChangeSchema,
  profileSchema,
  requestCodeSchema,
  requestEmailChange,
  updateCustomerProfile,
} from "@/modules/identity";
import { getMailFrom } from "@/server/mail";
import { runAction, writeCookies } from "../../_data/action";
import { requireCustomer } from "../../_data/session";

export async function updateProfileAction(input: unknown) {
  return runAction(profileSchema, input, async (profile, { ip }) => {
    const actor = await requireCustomer();
    await updateCustomerProfile(actor, actor.userId, profile, ip);
    refresh();
    return null;
  });
}

export async function requestEmailChangeAction(input: unknown) {
  return runAction(requestCodeSchema, input, async ({ email }, { ip }) => {
    await requestEmailChange(await requireCustomer(), email, ip);
    return { email, sender: getMailFrom() };
  });
}

export async function confirmEmailChangeAction(input: unknown) {
  return runAction(emailChangeSchema, input, async (change, { headers, ip }) => {
    await writeCookies(await confirmEmailChange(await requireCustomer(), change, headers, ip));
    refresh();
    return null;
  });
}

export async function saveInvoiceProfileAction(input: unknown) {
  return runAction(invoiceProfileSchema, input, async (profile, { ip }) => {
    await saveMyInvoiceProfile(await requireCustomer(), profile, ip);
    refresh();
    return null;
  });
}
