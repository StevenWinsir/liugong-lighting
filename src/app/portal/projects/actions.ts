"use server";

import { refresh } from "next/cache";
import {
  approvalSchema,
  approveDeliverable,
  changeRequestSchema,
  messageSchema,
  postMessage,
  requestChanges,
} from "@/modules/project";
import { runAction } from "../../_data/action";
import { requireCustomer } from "../../_data/session";

export async function approveAction(input: unknown) {
  return runAction(approvalSchema, input, async (review, { ip }) => {
    await approveDeliverable(await requireCustomer(), review, ip);
    refresh();
    return null;
  });
}

export async function requestChangesAction(input: unknown) {
  return runAction(changeRequestSchema, input, async (review, { ip }) => {
    await requestChanges(await requireCustomer(), review, ip);
    refresh();
    return null;
  });
}

export async function postMessageAction(input: unknown) {
  return runAction(messageSchema, input, async (message) => {
    await postMessage(await requireCustomer(), message);
    refresh();
    return null;
  });
}
