import { and, eq, inArray, lt, ne, or, sql } from "drizzle-orm";
import { anonymizedText, businessDefaults } from "@/config/business";
import { notificationDeliveries, notifications } from "@/db/schema";
import { getDb, type Transaction } from "@/server/db";

/** 邮箱会出现在收件人和防重复的编号里，两处一起去掉。 */
const withoutAddress = {
  recipient: anonymizedText,
  idempotencyKey: sql`'anonymized:' || ${notificationDeliveries}.id`,
  mergedKeys: sql`'{}'::text[]`,
  mergeKey: null,
};

/** 客户注销：删掉站内通知和还没发出的邮件，已发出的只去掉邮箱地址，保留发送记录。 */
export async function forgetRecipient(tx: Transaction, { userId, email }: { userId: string; email: string }) {
  await tx.delete(notifications).where(eq(notifications.recipientId, userId));
  const own = and(
    eq(notificationDeliveries.channel, "email"),
    or(eq(notificationDeliveries.recipientId, userId), eq(notificationDeliveries.recipient, email)),
  );
  await tx
    .delete(notificationDeliveries)
    .where(and(own, inArray(notificationDeliveries.status, ["pending", "failed"])));
  await tx.update(notificationDeliveries).set(withoutAddress).where(own);
}

/** 超过保留期的邮件记录不再需要收件地址（D8）。返回处理的条数。 */
export async function forgetOldRecipients(): Promise<number> {
  const result = await getDb()
    .update(notificationDeliveries)
    .set(withoutAddress)
    .where(
      and(
        eq(notificationDeliveries.channel, "email"),
        ne(notificationDeliveries.recipient, anonymizedText),
        lt(
          notificationDeliveries.createdAt,
          sql`now() - make_interval(months => ${businessDefaults.lostInquiryRetentionMonths})`,
        ),
      ),
    );
  return result.rowCount ?? 0;
}
