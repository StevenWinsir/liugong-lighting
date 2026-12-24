"use server";

import { refresh } from "next/cache";
import { messages } from "@/config/messages";
import { markRead, markReadSchema } from "@/modules/notification";
import { AppError } from "@/server/errors";
import { runAction } from "../_data/action";
import { getCurrentActor } from "../_data/session";

/** 客户和员工共用。只能修改自己的通知，由查询条件限制。 */
export async function markReadAction(input: unknown) {
  return runAction(markReadSchema, input, async ({ notificationId }) => {
    const actor = await getCurrentActor();
    if (!actor) throw new AppError("unauthenticated", messages.targetNotFound);
    await markRead(actor, notificationId);
    refresh();
    return null;
  });
}
