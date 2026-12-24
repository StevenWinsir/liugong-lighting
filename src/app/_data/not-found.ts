import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppError } from "@/server/errors";

const idSchema = z.uuid();

/** 网址里的编号。格式不对与查不到一样，都显示“没有找到”。 */
export async function pageId(params: Promise<{ id: string }>): Promise<string> {
  const parsed = idSchema.safeParse((await params).id);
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
