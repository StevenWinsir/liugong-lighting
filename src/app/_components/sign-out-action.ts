"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { routes } from "@/config/routes";
import { signOut } from "@/modules/identity";
import { writeCookies } from "../_data/action";
import { getCurrentActor } from "../_data/session";

/** 退出：服务器上的会话立即删除，回到对应的登录页。 */
export async function signOutAction(): Promise<void> {
  const actor = await getCurrentActor();
  await writeCookies(await signOut(new Headers(await headers())));
  redirect(actor && actor.role !== "customer" ? routes.staffLogin : routes.home);
}
