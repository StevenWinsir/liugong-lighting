"use server";

import { refresh } from "next/cache";
import {
  createMember,
  disableMember,
  memberIdSchema,
  memberSchema,
  resendPasswordLink,
  resetMemberTwoFactor,
  restoreMember,
} from "@/modules/identity";
import { runAction } from "../../_data/action";
import { requireStaff } from "../../_data/session";

// 权限由业务函数检查，见 src/modules/identity/members.ts。

export async function createMemberAction(input: unknown) {
  return runAction(memberSchema, input, async (member, { ip }) => {
    const result = await createMember(await requireStaff(), member, ip);
    refresh();
    return result;
  });
}

export async function resendPasswordLinkAction(input: unknown) {
  return runAction(memberIdSchema, input, async ({ memberId }, { ip }) =>
    resendPasswordLink(await requireStaff(), memberId, ip),
  );
}

export async function disableMemberAction(input: unknown) {
  return runAction(memberIdSchema, input, async ({ memberId }, { ip }) => {
    await disableMember(await requireStaff(), memberId, ip);
    refresh();
    return null;
  });
}

export async function restoreMemberAction(input: unknown) {
  return runAction(memberIdSchema, input, async ({ memberId }, { ip }) => {
    await restoreMember(await requireStaff(), memberId, ip);
    refresh();
    return null;
  });
}

export async function resetTwoFactorAction(input: unknown) {
  return runAction(memberIdSchema, input, async ({ memberId }, { ip }) => {
    await resetMemberTwoFactor(await requireStaff(), memberId, ip);
    refresh();
    return null;
  });
}
