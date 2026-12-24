"use server";

import { redirect } from "next/navigation";
import { routes } from "@/config/routes";
import {
  loginCodeSchema,
  loginRequestSchema,
  requestLoginCode,
  safeReturnPath,
  signInWithCode,
} from "@/modules/identity";
import { getMailFrom } from "@/server/mail";
import { runAction, writeCookies } from "../../_data/action";

export async function requestCodeAction(input: unknown) {
  return runAction(loginRequestSchema, input, async ({ email }, { ip }) => {
    await requestLoginCode(email, ip);
    return { email, sender: getMailFrom() };
  });
}

export async function loginAction(input: unknown, next: unknown) {
  return runAction(loginCodeSchema, input, async (credentials, { headers }) => {
    await writeCookies(await signInWithCode(credentials, headers));
    return redirect(safeReturnPath(next, routes.portal));
  });
}
