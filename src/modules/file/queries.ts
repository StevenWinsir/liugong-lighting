import { and, count, desc, eq, exists, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { listLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import type { UploadScene } from "@/config/upload";
import { fileWorkflow, type FileStatus } from "@/config/workflow";
import { fileDerivatives, files, users } from "@/db/schema";
import { recordAudit } from "@/modules/audit";
import { authorize, type Actor } from "@/modules/identity";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { isThumbnail, uploadedByMe, visibleTo, type Uploader } from "./access";
import { isReferenced } from "./cleanup";
import { isPreviewable } from "./signature";
import { DRAFT_OWNER } from "./upload";

/** 生成过缩小图的才显示预览小图。 */
const hasThumbnail = () =>
  exists(
    getDb()
      .select({ one: sql`1` })
      .from(fileDerivatives)
      .where(and(eq(fileDerivatives.fileId, files.id), isThumbnail)),
  );

export type FileState = {
  id: string;
  status: FileStatus;
  rejectReason: string | null;
  hasThumbnail: boolean;
};

/** 上传人查询自己几个文件的校验结果。 */
export async function getFileStates(uploader: Uploader, ids: string[]): Promise<FileState[]> {
  return getDb()
    .select({
      id: files.id,
      status: files.status,
      rejectReason: files.rejectReason,
      hasThumbnail: sql<boolean>`${hasThumbnail()}`,
    })
    .from(files)
    .where(and(inArray(files.id, ids), uploadedByMe(uploader), isNull(files.deletedAt)));
}

export type FileListItem = {
  id: string;
  name: string;
  size: number;
  scene: UploadScene;
  status: FileStatus;
  rejectReason: string | null;
  hasThumbnail: boolean;
  previewable: boolean;
  /** 被作品等内容使用中，不能删除 */
  inUse: boolean;
  uploader: string | null;
  createdAt: Date;
};

const statuses = Object.keys(fileWorkflow) as [FileStatus, ...FileStatus[]];

/** 列表页的网址参数，非法值回退到默认值（handoff 4.5）。 */
export const fileListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  status: z.enum(statuses).optional().catch(undefined),
});
export type FileListQuery = z.output<typeof fileListSchema>;

/** 后台文件列表。 */
export async function listFiles(
  actor: Actor,
  { page, status }: FileListQuery,
): Promise<{ items: FileListItem[]; pageCount: number }> {
  authorize(actor, "content.manage");
  const condition = and(visibleTo(actor), status && eq(files.status, status));
  const db = getDb();
  const [[total], rows] = await Promise.all([
    db.select({ value: count() }).from(files).where(condition),
    db
      .select({
        id: files.id,
        name: files.originalName,
        size: files.size,
        extension: files.extension,
        scene: files.scene,
        status: files.status,
        rejectReason: files.rejectReason,
        hasThumbnail: sql<boolean>`${hasThumbnail()}`,
        inUse: sql<boolean>`${isReferenced()}`,
        uploader: sql<string | null>`coalesce(nullif(${users.name}, ''), ${users.email})`,
        createdAt: files.createdAt,
      })
      .from(files)
      .leftJoin(users, eq(users.id, files.uploadedBy))
      .where(condition)
      .orderBy(desc(files.createdAt), desc(files.id))
      .limit(listLimits.pageSize)
      .offset((page - 1) * listLimits.pageSize),
  ]);
  return {
    items: rows.map(({ extension, ...row }) => ({ ...row, previewable: isPreviewable(extension) })),
    pageCount: Math.ceil(total!.value / listLimits.pageSize),
  };
}

/** 管理员删除文件：先标记，保留期过后由清理任务彻底删除。使用中的不能删。 */
export async function deleteFile(actor: Actor, fileId: string, ip: string): Promise<void> {
  authorize(actor, "content.manage");
  await getDb().transaction(async (tx) => {
    const [file] = await tx
      .select({ name: files.originalName, scene: files.scene, inUse: sql<boolean>`${isReferenced()}` })
      .from(files)
      .where(and(eq(files.id, fileId), visibleTo(actor)))
      .for("update");
    if (!file) throw new AppError("not_found", messages.targetNotFound);
    if (file.inUse) {
      throw new AppError("conflict", "这个文件正在使用，请先在对应的内容里移除，再来删除。");
    }
    await tx
      .update(files)
      .set({ deletedAt: sql`now()` })
      .where(eq(files.id, fileId));
    await recordAudit(tx, {
      actorId: actor.userId,
      action: "file.deleted",
      objectType: "file",
      objectId: fileId,
      changes: { name: file.name, scene: file.scene },
      ip,
    });
  });
}

/**
 * 业务模块移除自己引用的文件：标记删除，保留期过后由清理任务彻底删除。权限由调用方检查。
 * 还没传完的直接转为待清理，残留分块随下一次清理删除。
 */
export async function discardFile(tx: Transaction, fileId: string): Promise<void> {
  await tx
    .update(files)
    .set({
      deletedAt: sql`now()`,
      status: sql`case when ${files.status} = 'pending' then 'discarded' else ${files.status} end`,
    })
    .where(and(eq(files.id, fileId), isNull(files.deletedAt)));
}

/**
 * 业务表单提交时调用：确认这些文件是本人为这个用途上传、校验已通过，并改为归属真正的业务对象。
 * 只有可用的文件才能被业务引用（handoff 14.2）。必须和写入业务数据在同一事务。
 */
export async function claimFiles(
  tx: Transaction,
  actor: Actor,
  { fileIds, scene, owner }: {
    fileIds: readonly string[];
    scene: UploadScene;
    owner: { type: string; id: string };
  },
): Promise<void> {
  const ids = [...new Set(fileIds)];
  if (ids.length === 0) return;
  const claimed = await tx
    .update(files)
    .set({ ownerType: owner.type, ownerId: owner.id })
    .where(
      and(
        inArray(files.id, ids),
        eq(files.scene, scene),
        eq(files.status, "available"),
        eq(files.uploadedBy, actor.userId),
        eq(files.ownerType, DRAFT_OWNER),
        isNull(files.deletedAt),
      ),
    )
    .returning({ id: files.id });
  if (claimed.length !== ids.length) {
    throw new AppError("conflict", "有文件还没有通过校验或已被移除，请检查附件后重新提交。");
  }
}
