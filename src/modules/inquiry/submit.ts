import { createHash, randomUUID } from "node:crypto";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { documentPrefixes } from "@/config/business";
import { inquiryLimits } from "@/config/limits";
import { adminInquiryHref } from "@/config/routes";
import { inquiries, inquiryServices } from "@/db/schema";
import { recordAudit, recordStatusChange } from "@/modules/audit";
import { getSiteSettings } from "@/modules/content";
import { authorize, can, listStaffIdsByEmail, type Actor } from "@/modules/identity";
import { notify } from "@/modules/notification";
import { getDb, type Transaction } from "@/server/db";
import { nextDocumentNumber } from "@/server/document-number";
import { AppError } from "@/server/errors";
import { getLogger } from "@/server/logger";
import { enforceRateLimits, type RateLimitRule } from "@/server/rate-limit";
import { summarize } from "./notices";
import { issuePermit } from "./permit";
import type { StaffInquiryInput, Submission } from "./rules";

type Content = Omit<StaffInquiryInput, "submissionKey" | "sendReceipt">;
type Created = { id: string; number: string };

export type SubmitResult =
  /** 开关“提交需求须先验证邮箱”已打开，客户要先登录 */
  | { state: "verify_email" }
  | { state: "submitted"; permit: string };

/** 内容完全相同的提交得到相同的结果，字段顺序固定。 */
function hashContent(content: Content): string {
  const { services, ...fields } = content;
  const parts = [...Object.entries(fields), ["services", [...services].sort()]] as [string, unknown][];
  return createHash("sha256")
    .update(JSON.stringify(parts.sort(([a], [b]) => (a < b ? -1 : 1))))
    .digest("hex");
}

/** 双击、刷新后重试（提交编号相同），或短时间内换个页面又提交了一遍（内容相同）。 */
async function findDuplicate(
  tx: Transaction,
  submissionKey: string,
  contentHash: string,
): Promise<Created | undefined> {
  const [row] = await tx
    .select({ id: inquiries.id, number: inquiries.number })
    .from(inquiries)
    .where(
      and(
        eq(inquiries.contentHash, contentHash),
        isNull(inquiries.deletedAt),
        or(
          eq(inquiries.submissionKey, submissionKey),
          sql`${inquiries.createdAt} > now() - make_interval(mins => ${inquiryLimits.duplicateWindowMinutes})`,
        ),
      ),
    )
    .limit(1);
  return row;
}

type Entry = {
  content: Content;
  submissionKey: string;
  contentHash: string;
  customerId?: string;
  enteredBy?: string;
  sourcePage?: string | null;
  receiptTo: string | null;
  staffEmails: readonly string[];
  limits?: readonly RateLimitRule[];
};

/** 写入询单、状态历史和通知，全部在同一事务。重复提交返回原来的那一条。 */
async function insertInquiry(tx: Transaction, entry: Entry): Promise<Created & { duplicate: boolean }> {
  const { content, contentHash, customerId, enteredBy, sourcePage } = entry;
  // 同样内容的提交排队处理，双击时后到的一次能看到前一次的结果
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`inquiry:${contentHash}`}, 0))`);
  const duplicate = await findDuplicate(tx, entry.submissionKey, contentHash);
  if (duplicate) return { ...duplicate, duplicate: true };
  // 重复提交不占次数，所以放在查重之后
  await enforceRateLimits(entry.limits ?? [], tx);

  // 第一次其实已经提交成功、客户没看到结果又改了内容：两份都保留，由客服核对
  const [taken] = await tx
    .select({ id: inquiries.id })
    .from(inquiries)
    .where(eq(inquiries.submissionKey, entry.submissionKey));
  const staffIds = await listStaffIdsByEmail(tx, entry.staffEmails);
  const { services, ...fields } = content;
  const [created] = await tx
    .insert(inquiries)
    .values({
      ...fields,
      number: await nextDocumentNumber(tx, documentPrefixes.inquiry),
      submissionKey: taken ? randomUUID() : entry.submissionKey,
      contentHash,
      customerId,
      enteredBy,
      sourcePage,
    })
    .returning({ id: inquiries.id, number: inquiries.number });
  const { id, number } = created!;
  await tx.insert(inquiryServices).values(services.map((serviceType) => ({ inquiryId: id, serviceType })));
  await recordStatusChange(tx, {
    objectType: "inquiry",
    objectId: id,
    from: null,
    to: "new",
    actorId: enteredBy ?? customerId ?? null,
  });
  await notify(tx, {
    event: "inquirySubmitted",
    eventKey: `inquiry:${id}:submitted`,
    params: { number, summary: summarize(content) },
    // 回执发到表单里填的邮箱，不一定是登录邮箱
    customer: entry.receiptTo ? { email: entry.receiptTo } : undefined,
    href: { staff: adminInquiryHref(id) },
    ...(staffIds.length > 0 && { staffIds }),
  });
  return { id, number, duplicate: false };
}

/** 隐藏字段被填，或打开页面后几秒内就提交，都是程序的特征。提示可以重试，万一误判真人也不会丢单。 */
function assertHuman({ website, elapsedMs }: Submission): void {
  const tooFast = elapsedMs < inquiryLimits.minFillSeconds * 1000;
  if (!website && !tooFast) return;
  getLogger().warn({ alert: "inquiry_spam_blocked", honeypot: website !== "", tooFast }, "疑似程序提交的需求被拦截");
  throw new AppError("invalid_input", "提交没有成功，请过几秒再点一次“提交需求”。多次不成功时请直接打电话给我们。");
}

/** 客户在官网提交需求，不需要登录（R6-01、R6-04）。 */
export async function submitInquiry(
  actor: Actor | null,
  submission: Submission,
  ip: string,
): Promise<SubmitResult> {
  if (!can(actor, "inquiry.submit", { own: true })) {
    throw new AppError("conflict", "您登录的是工作室账号，请到后台“询单”里代客户录入。");
  }
  assertHuman(submission);
  // 开关直接读数据库，不用缓存，打开后立即生效（R6-T5）
  const settings = await getSiteSettings();
  if (!actor && settings.features.inquiryRequiresVerifiedEmail) return { state: "verify_email" };

  const { submissionKey, sourcePage } = submission;
  const content = contentOf(submission);
  const tooMany = "提交次数过多，请稍后再试，或直接打电话给我们。";
  // 先写范围小的，再写范围大的，见 enforceRateLimits
  const limits = [
    {
      key: `inquiry:email:${submission.email}`,
      max: inquiryLimits.perEmailPerDay,
      windowSeconds: 86_400,
      message: () => tooMany,
    },
    {
      key: `inquiry:ip:${ip}`,
      max: inquiryLimits.perIpPerHour,
      windowSeconds: 3_600,
      message: () => tooMany,
    },
  ];
  const { id } = await getDb().transaction((tx) =>
    insertInquiry(tx, {
      content,
      submissionKey,
      contentHash: hashContent(content),
      sourcePage,
      customerId: actor?.userId,
      receiptTo: submission.email,
      staffEmails: settings.notification.recipientEmails,
      limits,
    }),
  );
  return { state: "submitted", permit: issuePermit(id) };
}

/** 客服替打电话、加微信的客户录入（R6-06）。 */
export async function createInquiryForCustomer(
  actor: Actor,
  input: StaffInquiryInput,
  ip: string,
): Promise<Created> {
  authorize(actor, "inquiry.createForCustomer");
  const settings = await getSiteSettings();
  const content = contentOf(input);
  return getDb().transaction(async (tx) => {
    const { duplicate, ...created } = await insertInquiry(tx, {
      content,
      submissionKey: input.submissionKey,
      contentHash: hashContent(content),
      enteredBy: actor.userId,
      receiptTo: input.sendReceipt ? input.email : null,
      staffEmails: settings.notification.recipientEmails,
    });
    if (!duplicate) {
      await recordAudit(tx, {
        actorId: actor.userId,
        action: "inquiry.created",
        objectType: "inquiry",
        objectId: created.id,
        changes: { number: created.number },
        ip,
      });
    }
    return created;
  });
}

function contentOf(input: Content): Content {
  const { services, buildingType, city, projectName, height, area, budgetRange, expectedDate } = input;
  const { description, contactName, email, phone } = input;
  return {
    ...{ services, buildingType, city, projectName, height, area, budgetRange, expectedDate },
    ...{ description, contactName, email, phone },
  };
}
