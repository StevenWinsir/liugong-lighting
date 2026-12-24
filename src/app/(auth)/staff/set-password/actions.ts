"use server";

import { setPasswordSchema, setStaffPassword } from "@/modules/identity";
import { runAction } from "../../../_data/action";

export async function setPasswordAction(input: unknown) {
  return runAction(setPasswordSchema, input, async (values, { ip }) => {
    await setStaffPassword(values, ip);
    return null;
  });
}
