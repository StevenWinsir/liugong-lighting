import { and, count, desc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { customerSources } from "@/config/business";
import { listLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import { customerProfiles, users } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { deny, scopeOf, type Actor } from "./permissions";
import { auditableProfile } from "./profile";
import type { CustomerRecordInput } from "./rules";

/** 客户档案（R6-07），只有管理员能看到全部客户和内部备注。 */
function assertManager(actor: Actor): void {
  if (scopeOf(actor, "profile.manage") !== "all") deny(actor, "profile.manage");
}

export const customerListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  source: z
    .enum(Object.keys(customerSources) as [keyof typeof customerSources])
    .optional()
    .catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
});

const columns = {
  id: users.id,
  email: users.email,
  contactName: customerProfiles.contactName,
  company: customerProfiles.company,
  contactPhone: customerProfiles.contactPhone,
  customerType: customerProfiles.customerType,
  source: customerProfiles.source,
  city: customerProfiles.city,
  createdAt: users.createdAt,
};

function matching(q: string): SQL {
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const { contactName, company, contactPhone, city } = customerProfiles;
  return or(
    ...[users.email, contactName, company, contactPhone, city].map((column) => sql`${column} ilike ${pattern}`),
  )!;
}

export type CustomerRow = Awaited<ReturnType<typeof listCustomers>>["items"][number];

export async function listCustomers(
  actor: Actor,
  { page, source, q }: z.output<typeof customerListSchema>,
) {
  assertManager(actor);
  const condition = and(
    isNull(customerProfiles.deletedAt),
    source && eq(customerProfiles.source, source),
    q ? matching(q) : undefined,
  );
  const db = getDb();
  const [[total], items] = await Promise.all([
    db
      .select({ value: count() })
      .from(customerProfiles)
      .innerJoin(users, eq(users.id, customerProfiles.userId))
      .where(condition),
    db
      .select(columns)
      .from(customerProfiles)
      .innerJoin(users, eq(users.id, customerProfiles.userId))
      .where(condition)
      .orderBy(desc(users.createdAt), desc(users.id))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return { items, total: total!.value, pageCount: Math.ceil(total!.value / listLimits.pageSize) };
}

/** 档案的版本，保存时比对，避免覆盖别人或客户本人刚做的修改。 */
const revision = sql<string>`${customerProfiles.updatedAt}::text`;
const recordOf = (userId: string) =>
  and(eq(customerProfiles.userId, userId), isNull(customerProfiles.deletedAt));
const notFound = () => new AppError("not_found", messages.targetNotFound);

export async function getCustomerRecord(actor: Actor, userId: string) {
  assertManager(actor);
  const [record] = await getDb()
    .select({ ...columns, internalNote: customerProfiles.internalNote, revision })
    .from(customerProfiles)
    .innerJoin(users, eq(users.id, customerProfiles.userId))
    .where(recordOf(userId));
  if (!record) throw notFound();
  return record;
}

export async function updateCustomerRecord(
  actor: Actor,
  { customerId, revision: seen, internalNote, ...profile }: CustomerRecordInput,
  ip: string,
): Promise<void> {
  assertManager(actor);
  await getDb().transaction(async (tx) => {
    const [current] = await tx
      .select({ id: customerProfiles.id, internalNote: customerProfiles.internalNote, revision })
      .from(customerProfiles)
      .where(recordOf(customerId))
      .for("update");
    if (!current) throw notFound();
    if (current.revision !== seen) {
      throw new AppError(
        "conflict",
        "这份档案刚被修改过，这次没有保存。请先复制您填写的内容，再刷新页面核对。",
      );
    }
    await tx
      .update(customerProfiles)
      .set({ ...profile, internalNote })
      .where(eq(customerProfiles.id, current.id));
    await tx
      .update(users)
      .set({ name: profile.contactName ?? "" })
      .where(eq(users.id, customerId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "customer.profile_updated",
      objectType: "customer_profile",
      objectId: current.id,
      // 内部备注可能写有敏感内容，审计里只记有没有改
      changes: {
        ...auditableProfile(profile),
        noteChanged: current.internalNote !== internalNote,
      },
      ip,
    });
  });
}
