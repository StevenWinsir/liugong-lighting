"use server";

import { redirect } from "next/navigation";
import { routes } from "@/config/routes";
import {
  backupCodeSchema,
  safeReturnPath,
  signInStaff,
  staffLoginSchema,
  totpSchema,
  verifySecondFactor,
} from "@/modules/identity";
import { runAction, writeCookies } from "../../../_data/action";

/** 密码正确后：需要动态验证码时返回 two_factor，由页面显示下一步；否则直接跳转。 */
export async function staffLoginAction(input: unknown, next: unknown) {
  return runAction(staffLoginSchema, input, async (credentials, { headers, ip }) => {
    const { setCookies, step } = await signInStaff(credentials, headers, ip);
    await writeCookies(setCookies);
    if (step === "two_factor") return { step };
    return redirect(step === "setup" ? routes.staffTwoFactor : safeReturnPath(next, routes.admin));
  });
}

export async function verifyTotpAction(input: unknown, next: unknown) {
  return runAction(totpSchema, input, async ({ code }, { headers, ip }) => {
    await writeCookies(await verifySecondFactor({ method: "totp", code }, headers, ip));
    return redirect(safeReturnPath(next, routes.admin));
  });
}

export async function verifyBackupCodeAction(input: unknown, next: unknown) {
  return runAction(backupCodeSchema, input, async ({ code }, { headers, ip }) => {
    await writeCookies(await verifySecondFactor({ method: "backup_code", code }, headers, ip));
    return redirect(safeReturnPath(next, routes.admin));
  });
}
