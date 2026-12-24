import { createHmac, timingSafeEqual } from "node:crypto";
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { getEnv } from "@/config/env";
import { inquiryLimits } from "@/config/limits";
import { files, inquiries, inquiryAttachments } from "@/db/schema";
import { getDb } from "@/server/db";
import type { InquiryStatus } from "./rules";

/**
 * 未登录时的附件上传许可（handoff R6-03）：绑定一条询单，从提交起 24 小时内有效，只能给它添加附件，
 * 不能查看询单内容，也不能下载。令牌由询单编号和签名组成，不用另外建表；有效期以数据库里的提交时间为准。
 */
const sign = (inquiryId: string) =>
  createHmac("sha256", getEnv().BETTER_AUTH_SECRET).update(`inquiry-upload:${inquiryId}`).digest();

export const issuePermit = (inquiryId: string): string =>
  `${inquiryId}.${sign(inquiryId).toString("base64url")}`;

const TOKEN = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([\w-]{43})$/;

function readInquiryId(token: string): string | null {
  const [, inquiryId, signature] = TOKEN.exec(token) ?? [];
  if (!inquiryId || !signature) return null;
  return timingSafeEqual(sign(inquiryId), Buffer.from(signature, "base64url")) ? inquiryId : null;
}

/** 凭许可能看到的内容，只有编号和下一步需要的信息。 */
export type PermittedInquiry = {
  inquiryId: string;
  number: string;
  status: InquiryStatus;
  expiresAt: Date;
  /** 已收到的附件数，刷新页面后让客户知道之前传的还在 */
  attachmentCount: number;
};

/** 核对许可。伪造、过期或询单已删除时返回 null。 */
export async function readPermit(token: string | undefined): Promise<PermittedInquiry | null> {
  const inquiryId = token ? readInquiryId(token) : null;
  if (!inquiryId) return null;
  const expiresAt = sql<string>`${inquiries.createdAt} + make_interval(hours => ${inquiryLimits.uploadPermitHours})`;
  const [row] = await getDb()
    .select({ number: inquiries.number, status: inquiries.status, expiresAt })
    .from(inquiries)
    .where(
      and(eq(inquiries.id, inquiryId), isNull(inquiries.deletedAt), sql`${expiresAt} > now()`),
    );
  if (!row) return null;
  const [attachments] = await getDb()
    .select({ total: count() })
    .from(inquiryAttachments)
    .innerJoin(files, eq(files.id, inquiryAttachments.fileId))
    .where(
      and(
        eq(inquiryAttachments.inquiryId, inquiryId),
        inArray(files.status, ["verifying", "available"]),
        isNull(files.deletedAt),
      ),
    );
  return {
    inquiryId,
    number: row.number,
    status: row.status,
    expiresAt: new Date(row.expiresAt),
    attachmentCount: attachments!.total,
  };
}
