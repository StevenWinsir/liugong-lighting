import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { eq } from "drizzle-orm";
import type { UploadScene } from "@/config/upload";
import { files } from "@/db/schema";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { putObject } from "@/server/storage";
import { processFile } from "./process";
import { formatOf, rejectionOf } from "./rules";
import { contentTypeOf } from "./signature";
import { objectKeyFor } from "./upload";

/**
 * 从服务器本机导入一个文件，供录入命令使用。校验和图片处理与网页上传完全相同，
 * 只是当场执行，不经过任务队列。不合格时报错并说明原因。
 * 还没有被业务引用的文件，7 天后由清理任务删除，中途失败不会留下垃圾。
 */
export async function ingestFile({ path, scene, owner, uploadedBy }: {
  path: string;
  scene: UploadScene;
  owner: { type: string; id: string };
  uploadedBy: string;
}): Promise<string> {
  const name = basename(path).normalize("NFC");
  const extension = formatOf(name);
  const { size } = await stat(path);
  const rejection = rejectionOf(scene, { name, size });
  if (rejection) throw new AppError("invalid_input", `${name}：${rejection}`);

  const objectKey = objectKeyFor(scene, extension);
  const db = getDb();
  // 先登记再写入存储：写到一半中断时，清理任务才找得到残留
  const [file] = await db
    .insert(files)
    .values({
      bucket: "private",
      objectKey,
      originalName: name,
      extension,
      size,
      scene,
      status: "pending",
      uploadedBy,
      ownerType: owner.type,
      ownerId: owner.id,
    })
    .returning({ id: files.id });
  await putObject("private", objectKey, await readFile(path), contentTypeOf(extension));
  await db.update(files).set({ status: "verifying" }).where(eq(files.id, file!.id));
  await processFile(file!.id, { refreshCache: false });

  const [result] = await db
    .select({ status: files.status, rejectReason: files.rejectReason })
    .from(files)
    .where(eq(files.id, file!.id));
  if (result?.status !== "available") {
    throw new AppError("invalid_input", `${name}：${result?.rejectReason ?? "没有通过校验"}`);
  }
  return file!.id;
}
