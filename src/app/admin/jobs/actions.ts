"use server";

import { refresh } from "next/cache";
import { deliveryIdSchema, resendDelivery } from "@/modules/notification";
import { jobIdSchema, retryJob } from "@/modules/operation";
import { runAction } from "../../_data/action";
import { requireStaff } from "../../_data/session";

// 权限由业务函数检查，见 operation 和 notification 模块。

export async function retryJobAction(input: unknown) {
  return runAction(jobIdSchema, input, async ({ jobId }, { ip }) => {
    await retryJob(await requireStaff(), jobId, ip);
    refresh();
    return null;
  });
}

export async function resendDeliveryAction(input: unknown) {
  return runAction(deliveryIdSchema, input, async ({ deliveryId }, { ip }) => {
    await resendDelivery(await requireStaff(), deliveryId, ip);
    refresh();
    return null;
  });
}
