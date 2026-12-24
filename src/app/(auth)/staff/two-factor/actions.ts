"use server";

import { redirect } from "next/navigation";
import { encode } from "uqr";
import { loginHref, routes } from "@/config/routes";
import {
  confirmTwoFactorSetup,
  passwordSchema,
  startTwoFactorSetup,
  totpSchema,
} from "@/modules/identity";
import { runAction, writeCookies } from "../../../_data/action";
import { getCurrentActor } from "../../../_data/session";

/** 这里不能用 requireStaff：它会把未开启两步验证的管理员跳回本页。角色由业务函数检查。 */
async function requireSignedIn() {
  return (await getCurrentActor()) ?? redirect(loginHref(routes.staffLogin, routes.admin));
}

/** 把二维码转成一条 SVG 路径，密钥不经过任何外部服务。 */
function toQrCode(text: string) {
  const { data, size } = encode(text, { ecc: "M", border: 2 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
  return { path, size };
}

export async function startTwoFactorAction(input: unknown) {
  return runAction(passwordSchema, input, async ({ password }, { headers }) => {
    const { totpUri, backupCodes } = await startTwoFactorSetup(
      await requireSignedIn(),
      password,
      headers,
    );
    const secret = new URL(totpUri).searchParams.get("secret") ?? "";
    return { qrCode: toQrCode(totpUri), secret, backupCodes };
  });
}

export async function confirmTwoFactorAction(input: unknown) {
  return runAction(totpSchema, input, async ({ code }, { headers, ip }) => {
    await writeCookies(await confirmTwoFactorSetup(await requireSignedIn(), code, headers, ip));
    return redirect(routes.admin);
  });
}
