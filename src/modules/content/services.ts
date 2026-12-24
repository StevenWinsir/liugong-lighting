import { and, asc, eq, isNull } from "drizzle-orm";
import { faqs, services } from "@/db/schema";
import { getDb } from "@/server/db";

const fields = {
  slug: services.slug,
  name: services.name,
  summary: services.summary,
  body: services.body,
  receives: services.receives,
  suitableFor: services.suitableFor,
  materials: services.materials,
  duration: services.duration,
  updatedAt: services.updatedAt,
};
const isPublic = and(eq(services.isPublished, true), isNull(services.deletedAt));

/** 公开的服务项，按后台设定的顺序。 */
export async function listServices() {
  const rows = await getDb()
    .select(fields)
    .from(services)
    .where(isPublic)
    .orderBy(asc(services.sortOrder), asc(services.createdAt));
  return rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
}
export type Service = Awaited<ReturnType<typeof listServices>>[number];

export async function serviceExists(slug: string): Promise<boolean> {
  const rows = await getDb()
    .select({ slug: services.slug })
    .from(services)
    .where(and(eq(services.slug, slug), isPublic));
  return rows.length > 0;
}

/** 公开的常见问题，字段与折叠面板一致。 */
export async function listFaqs(): Promise<{ id: string; title: string; content: string }[]> {
  return getDb()
    .select({ id: faqs.id, title: faqs.question, content: faqs.answer })
    .from(faqs)
    .where(and(eq(faqs.isPublished, true), isNull(faqs.deletedAt)))
    .orderBy(asc(faqs.sortOrder), asc(faqs.createdAt));
}
