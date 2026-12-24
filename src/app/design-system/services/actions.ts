"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getEnv } from "@/config/env";
import { messages } from "@/config/messages";
import { sendTestNotification } from "@/modules/notification";
import { AppError } from "@/server/errors";
import { runAction } from "../../_data/action";
import { getCurrentActor } from "../../_data/session";

/** 服务端操作可以从任何页面调用，不能只靠页面地址拦截，这里再检查一次环境。 */
async function requireTester() {
  const actor = await getCurrentActor();
  if (!actor || getEnv().APP_ENV === "production") {
    throw new AppError("not_found", messages.targetNotFound);
  }
  return actor;
}

const none = z.undefined();

export async function sendTestNotificationAction() {
  return runAction(none, undefined, async () => {
    await sendTestNotification("quoteReceived", await requireTester(), randomUUID());
    return null;
  });
}

export async function sendTestAlertAction() {
  return runAction(none, undefined, async () => {
    await sendTestNotification("systemFailure", await requireTester(), randomUUID());
    return null;
  });
}
