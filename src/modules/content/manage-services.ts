import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { messages } from "@/config/messages";
import { faqs, services } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { authorize, type Actor } from "@/modules/identity";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import type { FaqInput, ServiceInput } from "./service-rules";

/** 后台维护服务项和常见问题（R6-09）。服务项的数量和网址固定，只改内容；常见问题可以增删。 */

const notFound = () => new AppError("not_found", messages.targetNotFound);
const editedByOthers = () =>
  new AppError(
    "conflict",
    "这一项刚被其他人改过，这次没有保存。您填写的内容还在，请先复制需要保留的部分，再刷新页面核对。",
  );
const LIST_LIMIT = 200;

export async function listManagedServices(actor: Actor) {
  authorize(actor, "content.manage");
  return getDb()
    .select({
      id: services.id,
      slug: services.slug,
      name: services.name,
      summary: services.summary,
      body: services.body,
      receives: services.receives,
      suitableFor: services.suitableFor,
      materials: services.materials,
      duration: services.duration,
      sortOrder: services.sortOrder,
      isPublished: services.isPublished,
      revision: sql<string>`${services.updatedAt}::text`,
    })
    .from(services)
    .where(isNull(services.deletedAt))
    .orderBy(asc(services.sortOrder), asc(services.createdAt))
    .limit(LIST_LIMIT);
}
export type ManagedService = Awaited<ReturnType<typeof listManagedServices>>[number];

export async function getManagedService(actor: Actor, serviceId: string): Promise<ManagedService> {
  const found = (await listManagedServices(actor)).find(({ id }) => id === serviceId);
  if (!found) throw notFound();
  return found;
}

export async function saveService(
  actor: Actor,
  { serviceId, revision, ...values }: ServiceInput,
  ip: string,
): Promise<void> {
  authorize(actor, "content.manage");
  await getDb().transaction(async (tx) => {
    const target = and(eq(services.id, serviceId), isNull(services.deletedAt));
    const [current] = await tx
      .select({ revision: sql<string>`${services.updatedAt}::text` })
      .from(services)
      .where(target)
      .for("update");
    if (!current) throw notFound();
    if (current.revision !== revision) throw editedByOthers();
    await tx.update(services).set(values).where(target);
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "service.updated",
      objectType: "service",
      objectId: serviceId,
      changes: { name: values.name, isPublished: values.isPublished },
      ip,
    });
  });
}

export async function listManagedFaqs(actor: Actor) {
  authorize(actor, "content.manage");
  return getDb()
    .select({
      id: faqs.id,
      question: faqs.question,
      answer: faqs.answer,
      sortOrder: faqs.sortOrder,
      isPublished: faqs.isPublished,
      revision: sql<string>`${faqs.updatedAt}::text`,
    })
    .from(faqs)
    .where(isNull(faqs.deletedAt))
    .orderBy(asc(faqs.sortOrder), asc(faqs.createdAt))
    .limit(LIST_LIMIT);
}
export type ManagedFaq = Awaited<ReturnType<typeof listManagedFaqs>>[number];

export async function saveFaq(
  actor: Actor,
  { faqId, revision, ...values }: FaqInput,
  ip: string,
): Promise<void> {
  authorize(actor, "content.manage");
  await getDb().transaction(async (tx) => {
    let id = faqId;
    if (id) {
      const target = and(eq(faqs.id, id), isNull(faqs.deletedAt));
      const [current] = await tx
        .select({ revision: sql<string>`${faqs.updatedAt}::text` })
        .from(faqs)
        .where(target)
        .for("update");
      if (!current) throw notFound();
      if (current.revision !== revision) throw editedByOthers();
      await tx.update(faqs).set(values).where(target);
    } else {
      const [created] = await tx.insert(faqs).values(values).returning({ id: faqs.id });
      id = created!.id;
    }
    await recordAudit(tx, {
      actorId: actor.userId,
      action: faqId ? "faq.updated" : "faq.created",
      objectType: "faq",
      objectId: id,
      changes: { question: values.question, isPublished: values.isPublished },
      ip,
    });
  });
}

export async function deleteFaq(actor: Actor, faqId: string, ip: string): Promise<void> {
  authorize(actor, "content.manage");
  await getDb().transaction(async (tx) => {
    const [deleted] = await tx
      .update(faqs)
      .set({ deletedAt: sql`now()`, isPublished: false })
      .where(and(eq(faqs.id, faqId), isNull(faqs.deletedAt)))
      .returning({ question: faqs.question });
    if (!deleted) throw notFound();
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "faq.deleted",
      objectType: "faq",
      objectId: faqId,
      changes: deleted,
      ip,
    });
  });
}
