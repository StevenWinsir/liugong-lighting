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
  putObject,
  targetOf,
  type BucketTarget,
  type UploadCredential,
} from "@/server/storage";
import { authorizeUpload, uploadedByMe, type Uploader } from "./access";
import { formatOf, type CreateUploadInput, type UploadFileInput } from "./rules";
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
async function findResumable(tx: Transaction, uploader: Uploader, { scene, owner, isShared }: Destination, input: UploadFileInput) {
  const [row] = await tx
    .select({ id: files.id, objectKey: files.objectKey })
    .from(files)
    .where(
      and(
        uploadedByMe(uploader),
        eq(files.ownerType, owner.type),
        // 重新打开表单时编号会变，业务对象的编号不变
        isShared ? eq(files.ownerId, owner.id) : undefined,
        eq(files.status, "pending"),
        eq(files.scene, scene),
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

async function assertRoom(tx: Transaction, uploader: Uploader, { scene, owner, isShared }: Destination): Promise<void> {
  const { maxCount } = uploadScenes[scene];
  const [row] = await tx
    .select({ total: count() })
    .from(files)
    .where(
      and(
        eq(files.ownerType, owner.type),
        eq(files.ownerId, owner.id),
        eq(files.scene, scene),
        isShared ? undefined : uploadedByMe(uploader),
        isNull(files.deletedAt),
        notInArray(files.status, ["rejected", "discarded"]),
      ),
    );
  if (row!.total >= maxCount) {
    throw new AppError("invalid_input", `最多上传 ${maxCount} 个文件，请先移除不需要的再添加。`);
  }
}

/** 文件登记到哪里。 */
type Destination = {
  scene: UploadScene;
  owner: { type: string; id: string };
  /** 归在业务对象名下，不同的人上传的一起计数；否则是上传人自己的表单 */
  isShared: boolean;
  /** 登记文件时，在同一事务写入业务数据。续传同一文件时会再次调用 */
  onRegistered?: (tx: Transaction, fileId: string) => Promise<void>;
};

/** 申请上传：检查权限、格式、大小、数量和频率，登记文件，返回只能写入这一个路径的临时凭证。 */
export async function createUpload(
  actor: Actor,
  { scene, draftId, ...input }: CreateUploadInput,
): Promise<UploadTicket> {
  authorizeUpload(actor, scene);
  return register(actor, { scene, owner: { type: DRAFT_OWNER, id: draftId }, isShared: false }, input);
}

/** 直接传到业务对象名下。有没有权限动这个对象，由调用的业务模块先行检查。 */
export async function createOwnedUpload(
  uploader: Uploader,
  destination: Omit<Destination, "isShared">,
  input: UploadFileInput,
): Promise<UploadTicket> {
  return register(uploader, { ...destination, isShared: true }, input);
}

async function register(
  uploader: Uploader,
  destination: Destination,
  input: UploadFileInput,
): Promise<UploadTicket> {
  const { scene, owner, isShared, onRegistered } = destination;
  const userId = "permit" in uploader ? null : uploader.userId;
  const subject = userId ? `user:${userId}` : `${owner.type}:${owner.id}`;
  await enforceRateLimits([
    {
      key: `upload:${subject}`,
      max: uploadLimits.filesPerUserPerHour,
      windowSeconds: 3600,
      message: (seconds) => `上传过于频繁，请 ${Math.ceil(seconds / 60)} 分钟后再试。`,
    },
  ]);

  const { file, resumed } = await getDb().transaction(async (tx) => {
    // 同一个人（或同一业务对象）的申请排队处理，否则同时选多个文件会绕过数量限制，或把同一文件登记两次
    const queue = `upload:${isShared ? `${owner.type}:${owner.id}` : subject}`;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${queue}, 0))`);
    const existing = await findResumable(tx, uploader, destination, input);
    if (existing) {
      await tx
        .update(files)
        .set({ ownerType: owner.type, ownerId: owner.id })
        .where(eq(files.id, existing.id));
      await onRegistered?.(tx, existing.id);
      return { file: existing, resumed: true };
    }
    await assertRoom(tx, uploader, destination);
    const extension = formatOf(input.name);
    const [created] = await tx
      .insert(files)
      .values({
        bucket: "private",
        objectKey: objectKeyFor(scene, extension),
        originalName: input.name,
        extension,
        size: input.size,
        scene,
        uploadedBy: userId,
        ownerType: owner.type,
        ownerId: owner.id,
        clientModifiedAt: new Date(input.modifiedAt),
      })
      .returning({ id: files.id, objectKey: files.objectKey });
    await onRegistered?.(tx, created!.id);
    return { file: created!, resumed: false };
  });

  try {
    // 上次已经传完、只是没来得及通知服务端：不用再传一遍
    if (resumed && (await headObject("private", file.objectKey))?.size === input.size) {
      return { fileId: file.id, status: await completeUpload(uploader, file.id) };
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
const ownFile = (uploader: Uploader, fileId: string) =>
  and(eq(files.id, fileId), uploadedByMe(uploader), isNull(files.deletedAt));

const notFound = () => new AppError("not_found", messages.targetNotFound);

/** 凭证快到期时续签，仍然只能写原来的路径。 */
export async function renewUpload(uploader: Uploader, fileId: string): Promise<UploadCredential> {
  const [file] = await getDb()
    .select({ objectKey: files.objectKey })
    .from(files)
    .where(and(ownFile(uploader, fileId), eq(files.status, "pending")));
  if (!file) throw notFound();
  try {
    return await issueUploadCredential(file.objectKey);
  } catch (error) {
    throw unavailable(error);
  }
}

/** 浏览器报告上传完成。这里只排队，文件是否真的可用以 Worker 核对的结果为准。可以重复调用。 */
export async function completeUpload(uploader: Uploader, fileId: string): Promise<FileStatus> {
  return getDb().transaction(async (tx) => {
    const [file] = await tx
      .select({ status: files.status })
      .from(files)
      .where(ownFile(uploader, fileId))
      .for("update");
    if (!file) throw notFound();
    if (file.status !== "pending") return file.status;
    await tx.update(files).set({ status: "verifying" }).where(eq(files.id, fileId));
    await enqueue(tx, "fileProcess", { fileId });
    return "verifying";
  });
}

/**
 * 移除自己刚上传的文件，只限还没有提交的表单。已经归在业务对象名下的，由 release 判断能不能撤回，
 * 并删除业务数据里的登记；没有传入 release 的一律不能移除。
 * 没传完的立即清除残留分块；已经传完的标记删除，由清理任务在保留期后彻底删除。
 */
export async function removeUpload(
  uploader: Uploader,
  fileId: string,
  release?: (tx: Transaction, fileId: string) => Promise<boolean>,
): Promise<void> {
  const removed = await getDb().transaction(async (tx) => {
    const [file] = await tx
      .select({ status: files.status, objectKey: files.objectKey, ownerType: files.ownerType })
      .from(files)
      .where(ownFile(uploader, fileId))
      .for("update");
    if (!file) throw notFound();
    if (file.ownerType !== DRAFT_OWNER && !(await release?.(tx, fileId))) throw notFound();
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

/** 登记一个由系统生成的文件，例如报价单 PDF。没有上传人，内容当场写入，不需要再校验。 */
export async function storeGeneratedFile({ scene, owner, name, body }: {
  scene: UploadScene;
  owner: { type: string; id: string };
  name: string;
  body: Buffer;
}): Promise<string> {
  const extension = formatOf(name);
  const objectKey = objectKeyFor(scene, extension);
  const db = getDb();
  // 先登记再写入存储：中途失败时，清理任务才找得到残留
  const [file] = await db
    .insert(files)
    .values({
      bucket: "private",
      objectKey,
      originalName: name,
      extension,
      size: body.length,
      scene,
      ownerType: owner.type,
      ownerId: owner.id,
    })
    .returning({ id: files.id });
  await putObject("private", objectKey, body, contentTypeOf(extension));
  const stored = await headObject("private", objectKey);
  if (stored?.size !== body.length) throw new Error("写入存储后大小不一致");
  await db
    .update(files)
    .set({ status: "available", checksum: stored.checksum })
    .where(eq(files.id, file!.id));
  return file!.id;
}
