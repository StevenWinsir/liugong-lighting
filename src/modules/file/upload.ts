import { randomUUID } from "node:crypto";
import { and, count, eq, isNull, notInArray, sql } from "drizzle-orm";
import { getEnv } from "@/config/env";
import { uploadLimits } from "@/config/limits";
import { messages } from "@/config/messages";
import { site } from "@/config/site";
import { uploadPolicy, uploadScenes, type UploadScene } from "@/config/upload";
import type { FileStatus } from "@/config/workflow";
import { files } from "@/db/schema";
import type { Actor } from "@/modules/identity";
import { getDb, type Transaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { enqueue } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { enforceRateLimits } from "@/server/rate-limit";
import {
  abortUploads,
  deleteObject,
  headObject,
  issueUploadCredential,
  targetOf,
  type BucketTarget,
  type UploadCredential,
} from "@/server/storage";
import { authorizeUpload } from "./access";
import { formatOf, type CreateUploadInput } from "./rules";
import { contentTypeOf } from "./signature";

/** 表单还没提交时，文件归在这个类型下，编号由页面生成。 */
export const DRAFT_OWNER = "draft";

export type UploadTicket = {
  fileId: string;
  status: FileStatus;
  /** 已经传完时没有这一项，浏览器直接等校验结果 */
  target?: BucketTarget & { key: string; contentType: string; credential: UploadCredential };
};

/** 路径只含环境、用途、年月和随机标识，不含客户名和原始文件名（handoff 14.1）。 */
export function objectKeyFor(scene: UploadScene, extension: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: site.timeZone,
    year: "numeric",
    month: "2-digit",
  }).format(now);
  return `${getEnv().APP_ENV}/${scene}/${parts.replace("-", "")}/${randomUUID()}.${extension}`;
}

const unfinishedSince = sql`now() - make_interval(hours => ${uploadPolicy.unfinishedUploadTtlHours})`;

/** 刷新页面后重选同一文件：用原来的记录和路径，浏览器才能接着已传的分块继续。 */
async function findResumable(tx: Transaction, actor: Actor, input: CreateUploadInput) {
  const [row] = await tx
    .select({ id: files.id, objectKey: files.objectKey })
    .from(files)
    .where(
      and(
        eq(files.uploadedBy, actor.userId),
        eq(files.status, "pending"),
        eq(files.scene, input.scene),
        eq(files.originalName, input.name),
        eq(files.size, input.size),
        eq(files.clientModifiedAt, new Date(input.modifiedAt)),
        isNull(files.deletedAt),
        sql`${files.createdAt} > ${unfinishedSince}`,
      ),
    )
    .limit(1)
    .for("update");
  return row;
}

async function assertRoom(tx: Transaction, actor: Actor, input: CreateUploadInput): Promise<void> {
  const { maxCount } = uploadScenes[input.scene];
  const [row] = await tx
    .select({ total: count() })
    .from(files)
    .where(
      and(
        eq(files.ownerType, DRAFT_OWNER),
        eq(files.ownerId, input.draftId),
        eq(files.scene, input.scene),
        eq(files.uploadedBy, actor.userId),
        isNull(files.deletedAt),
        notInArray(files.status, ["rejected", "discarded"]),
      ),
    );
  if (row!.total >= maxCount) {
    throw new AppError("invalid_input", `最多上传 ${maxCount} 个文件，请先移除不需要的再添加。`);
  }
}

/** 申请上传：检查权限、格式、大小、数量和频率，登记文件，返回只能写入这一个路径的临时凭证。 */
export async function createUpload(actor: Actor, input: CreateUploadInput): Promise<UploadTicket> {
  authorizeUpload(actor, input.scene);
  await enforceRateLimits([
    {
      key: `upload:user:${actor.userId}`,
      max: uploadLimits.filesPerUserPerHour,
      windowSeconds: 3600,
      message: (seconds) => `上传过于频繁，请 ${Math.ceil(seconds / 60)} 分钟后再试。`,
    },
  ]);

  const { file, resumed } = await getDb().transaction(async (tx) => {
    // 同一个人的申请排队处理，否则同时选多个文件会绕过数量限制，或把同一文件登记两次
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`upload:${actor.userId}`}, 0))`);
    const existing = await findResumable(tx, actor, input);
    if (existing) {
      await tx
        .update(files)
        .set({ ownerType: DRAFT_OWNER, ownerId: input.draftId })
        .where(eq(files.id, existing.id));
      return { file: existing, resumed: true };
    }
    await assertRoom(tx, actor, input);
    const extension = formatOf(input.name);
    const [created] = await tx
      .insert(files)
      .values({
        bucket: "private",
        objectKey: objectKeyFor(input.scene, extension),
        originalName: input.name,
        extension,
        size: input.size,
        scene: input.scene,
        uploadedBy: actor.userId,
        ownerType: DRAFT_OWNER,
        ownerId: input.draftId,
        clientModifiedAt: new Date(input.modifiedAt),
      })
      .returning({ id: files.id, objectKey: files.objectKey });
    return { file: created!, resumed: false };
  });

  try {
    // 上次已经传完、只是没来得及通知服务端：不用再传一遍
    if (resumed && (await headObject("private", file.objectKey))?.size === input.size) {
      return { fileId: file.id, status: await completeUpload(actor, file.id) };
    }
    return await ticketFor(file.id, file.objectKey);
  } catch (error) {
    throw unavailable(error);
  }
}

async function ticketFor(fileId: string, key: string): Promise<UploadTicket> {
  const credential = await issueUploadCredential(key);
  return {
    fileId,
    status: "pending",
    target: {
      ...targetOf("private"),
      key,
      contentType: contentTypeOf(formatOf(key)),
      credential,
    },
  };
}

function unavailable(error: unknown): AppError {
  if (error instanceof AppError) return error;
  getLogger().error({ err: error, alert: "storage_unavailable" }, "存储服务不可用");
  return new AppError("unavailable", "暂时无法上传，请过几分钟再试。", { cause: error });
}

/** 上传人自己的文件。状态不对或不是自己的，一律按不存在处理。 */
const ownFile = (actor: Actor, fileId: string) =>
  and(eq(files.id, fileId), eq(files.uploadedBy, actor.userId), isNull(files.deletedAt));

const notFound = () => new AppError("not_found", messages.targetNotFound);

/** 凭证快到期时续签，仍然只能写原来的路径。 */
export async function renewUpload(actor: Actor, fileId: string): Promise<UploadCredential> {
  const [file] = await getDb()
    .select({ objectKey: files.objectKey })
    .from(files)
    .where(and(ownFile(actor, fileId), eq(files.status, "pending")));
  if (!file) throw notFound();
  try {
    return await issueUploadCredential(file.objectKey);
  } catch (error) {
    throw unavailable(error);
  }
}

/** 浏览器报告上传完成。这里只排队，文件是否真的可用以 Worker 核对的结果为准。可以重复调用。 */
export async function completeUpload(actor: Actor, fileId: string): Promise<FileStatus> {
  return getDb().transaction(async (tx) => {
    const [file] = await tx
      .select({ status: files.status })
      .from(files)
      .where(ownFile(actor, fileId))
      .for("update");
    if (!file) throw notFound();
    if (file.status !== "pending") return file.status;
    await tx.update(files).set({ status: "verifying" }).where(eq(files.id, fileId));
    await enqueue(tx, "fileProcess", { fileId });
    return "verifying";
  });
}

/**
 * 移除自己刚上传的文件，只限还没有提交的表单。
 * 没传完的立即清除残留分块；已经传完的标记删除，由清理任务在保留期后彻底删除。
 */
export async function removeUpload(actor: Actor, fileId: string): Promise<void> {
  const removed = await getDb().transaction(async (tx) => {
    const [file] = await tx
      .select({ status: files.status, objectKey: files.objectKey, ownerType: files.ownerType })
      .from(files)
      .where(ownFile(actor, fileId))
      .for("update");
    if (!file || file.ownerType !== DRAFT_OWNER) throw notFound();
    const unfinished = file.status === "pending";
    await tx
      .update(files)
      .set({ deletedAt: sql`now()`, ...(unfinished && { status: "discarded" as const }) })
      .where(eq(files.id, fileId));
    return { ...file, unfinished };
  });
  if (!removed.unfinished) return;
  try {
    await abortUploads("private", removed.objectKey);
    await deleteObject("private", removed.objectKey);
    await getDb().delete(files).where(eq(files.id, fileId));
  } catch (error) {
    // 记录还在，清理任务会再处理
    getLogger().warn({ err: error, fileId }, "移除上传时清除残留失败，留给清理任务");
  }
}
