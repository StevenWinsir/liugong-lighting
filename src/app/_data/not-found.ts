import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppError } from "@/server/errors";

const idSchema = z.uuid();

/** 网址里的编号。格式不对与查不到一样，都显示“没有找到”。 */
export const pageId = (params: Promise<{ id: string }>): Promise<string> => childId(params, "id");

/** 网址里不叫 id 的编号，例如项目下的成果。 */
export async function childId<K extends string>(
  params: Promise<Record<K, string>>,
  key: K,
): Promise<string> {
  const parsed = idSchema.safeParse((await params)[key]);
  return parsed.success ? parsed.data : notFound();
}

/** 业务函数查不到或无权查看时，页面显示“没有找到”。 */
export async function orNotFound<T>(result: Promise<T>): Promise<T> {
  try {
    return await result;
  } catch (error) {
    if (error instanceof AppError && error.kind === "not_found") notFound();
    throw error;
  }
}
