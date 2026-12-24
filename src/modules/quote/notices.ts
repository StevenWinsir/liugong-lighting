import type { NotificationEvent } from "@/config/notifications";
import { adminQuoteHref, portalQuoteHref } from "@/config/routes";
import { isActiveStaff, listAdminIds } from "@/modules/identity";
import type { LockedInquiry } from "@/modules/inquiry";
import { notify } from "@/modules/notification";
import type { Transaction } from "@/server/db";

type Subject = {
  quote: { id: string; number: string };
  inquiry: Pick<LockedInquiry, "assigneeId" | "customerId" | "email">;
};

/** 收到报价相关通知的成员：询单负责人和全部管理员。 */
async function staffFor(tx: Transaction, assigneeId: string | null): Promise<string[]> {
  const admins = await listAdminIds(tx);
  const assignee = assigneeId && (await isActiveStaff(tx, assigneeId)) ? [assigneeId] : [];
  return [...new Set([...assignee, ...admins])];
}

/** 有账号的通知到账号，还没登录过的发到询单上的邮箱。都没有时为空。 */
const customerOf = ({ customerId, email }: Subject["inquiry"]) =>
  customerId ? { userId: customerId } : email ? { email } : undefined;

/** 发出报价相关的通知。摘要里不写金额和联系方式（handoff 15.3）。 */
export async function notifyQuote(
  tx: Transaction,
  { quote, inquiry }: Subject,
  {
    event,
    key,
    summary,
    only,
  }: { event: NotificationEvent; key: string; summary: string; only?: "customer" | "staff" },
): Promise<void> {
  await notify(tx, {
    event,
    eventKey: `quote:${quote.id}:${key}`,
    params: { number: quote.number, summary },
    customer: customerOf(inquiry),
    staffIds: await staffFor(tx, inquiry.assigneeId),
    href: { customer: portalQuoteHref(quote.id), staff: adminQuoteHref(quote.id) },
    only,
  });
}
