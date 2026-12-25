import { recordAudit } from "@/modules/audit";
import { removeInvoiceProfile } from "@/modules/finance";
import { closeCustomerAccount, lockCustomerToClose, type Actor } from "@/modules/identity";
import { anonymizeInquiry, listExpiredInquiries, listInquiriesToForget } from "@/modules/inquiry";
import { forgetOldRecipients, forgetRecipient } from "@/modules/notification";
import { hasActiveProject, maskCustomerMessages } from "@/modules/project";
import { anonymizeQuotes } from "@/modules/quote";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import { mailTemplates, sendMail } from "@/server/mail";
import type { CloseAccountInput } from "./rules";

const activeProject = () =>
  new AppError("conflict", "还有没结束的项目，暂时不能注销。项目完结或终止后再操作；急需处理时请联系工作室。");

/**
 * 注销客户账号（R8-07）。客户本人操作，或客户来电来信后由管理员代办。
 * 个人信息去掉；合同、已接受的报价、收款、发票和项目记录依法保存，仍可按编号查到。
 */
export async function closeAccount(
  actor: Actor,
  { customerId, confirmation }: CloseAccountInput,
  ip: string,
): Promise<void> {
  const email = await getDb().transaction(async (tx) => {
    const customer = await lockCustomerToClose(tx, actor, customerId);
    if (customer.email !== confirmation) {
      throw new AppError("invalid_input", "输入的邮箱和登录邮箱不一致，请核对。");
    }
    if (await hasActiveProject(tx, customerId)) throw activeProject();
    for (const inquiryId of await listInquiriesToForget(tx, { userId: customerId, email: customer.email })) {
      if (await anonymizeInquiry(tx, inquiryId, { actorId: actor.userId, reason: "客户注销账号" })) {
        await anonymizeQuotes(tx, inquiryId, actor.userId);
      }
    }
    // 上面的询单都已锁定。刚才检查之后客户可能在另一台设备上接受了报价，这里再核对一次
    if (await hasActiveProject(tx, customerId)) throw activeProject();
    await maskCustomerMessages(tx, customerId);
    await removeInvoiceProfile(tx, customerId);
    await forgetRecipient(tx, { userId: customerId, email: customer.email });
    await closeCustomerAccount(tx, customerId);
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "customer.account_closed",
      objectType: "user",
      objectId: customerId,
      changes: { by: actor.userId === customerId ? "客户本人" : "管理员" },
      ip,
    });
    return customer.email;
  });
  try {
    await sendMail(email, mailTemplates.accountClosed());
  } catch {
    // 已经注销成功，通知发不出去不能让用户以为失败；发送失败的原因已由邮件层记录
    getLogger().error({ alert: "account_closed_notice_failed", userId: customerId }, "注销账号的通知没有发出");
  }
}

/** 一次最多处理多少条，没处理完的第二天继续。 */
const BATCH = 500;

/** 每天去除到期的个人信息：没有成交、超过保留期的询单，以及同样久以前的收件地址（D8）。 */
export async function anonymizeExpired(): Promise<{ anonymizedInquiries: number; anonymizedDeliveries: number }> {
  let anonymizedInquiries = 0;
  for (const inquiryId of await listExpiredInquiries(BATCH)) {
    // 一条一个事务：中途失败时，已经处理的不会退回
    await getDb().transaction(async (tx) => {
      if (!(await anonymizeInquiry(tx, inquiryId, { actorId: null, reason: "超过保留期限" }))) return;
      await anonymizeQuotes(tx, inquiryId, null);
      anonymizedInquiries += 1;
    });
  }
  return { anonymizedInquiries, anonymizedDeliveries: await forgetOldRecipients() };
}
