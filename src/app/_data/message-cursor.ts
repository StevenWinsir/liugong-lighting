import "server-only";
import { z } from "zod";
import type { MessageItem } from "@/modules/project";
import { readSearchParams } from "./search-params";

const schema = z.object({ before: z.coerce.date().optional().catch(undefined) });

/** 网址里的“更早的留言”位置，非法值当作没有。 */
export async function messageCursor(
  searchParams: Promise<Record<string, string | string[] | undefined>>,
): Promise<Date | undefined> {
  return schema.parse(await readSearchParams(searchParams)).before;
}

export const olderMessagesHref = (
  path: string,
  { items, hasMore }: { items: readonly MessageItem[]; hasMore: boolean },
): string | null =>
  hasMore && items[0] ? `${path}?before=${items[0].createdAt.toISOString()}` : null;
