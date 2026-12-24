"use server";

import { refresh } from "next/cache";
import type { z } from "zod";
import {
  contractFileSchema,
  contractSchema,
  createInvoice,
  invoiceIssueSchema,
  invoiceSchema,
  invoiceVoidSchema,
  issueInvoice,
  paymentSchema,
  recordPayment,
  removeContractFile,
  reversalSchema,
  reversePayment,
  saveContract,
  voidInvoice,
} from "@/modules/finance";
import type { Actor } from "@/modules/identity";
import { finalReleaseSchema, projectIdSchema, releaseFinals, revokeRelease } from "@/modules/project";
import { runAction } from "../../../../_data/action";
import { requireStaff } from "../../../../_data/session";

// 权限由业务函数检查，见 src/modules/finance 和 src/modules/project/release。

/** 执行一次操作，然后刷新当前页面。 */
const perform = <S extends z.ZodType>(
  schema: S,
  input: unknown,
  run: (actor: Actor, input: z.output<S>, ip: string) => Promise<unknown>,
) =>
  runAction(schema, input, async (parsed, { ip }) => {
    await run(await requireStaff(), parsed, ip);
    refresh();
    return null;
  });

/** 保存后由页面跳回收款页，不在这里刷新。 */
export async function saveContractAction(input: unknown) {
  return runAction(contractSchema, input, async (contract, { ip }) => {
    await saveContract(await requireStaff(), contract, ip);
    return null;
  });
}
export async function removeContractFileAction(input: unknown) {
  return perform(contractFileSchema, input, removeContractFile);
}
export async function recordPaymentAction(input: unknown) {
  return perform(paymentSchema, input, recordPayment);
}
export async function reversePaymentAction(input: unknown) {
  return perform(reversalSchema, input, reversePayment);
}
export async function createInvoiceAction(input: unknown) {
  return perform(invoiceSchema, input, createInvoice);
}
export async function issueInvoiceAction(input: unknown) {
  return perform(invoiceIssueSchema, input, issueInvoice);
}
export async function voidInvoiceAction(input: unknown) {
  return perform(invoiceVoidSchema, input, voidInvoice);
}
export async function releaseFinalsAction(input: unknown) {
  return perform(finalReleaseSchema, input, releaseFinals);
}
export async function revokeReleaseAction(input: unknown) {
  return perform(projectIdSchema, input, revokeRelease);
}
