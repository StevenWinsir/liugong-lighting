import type COS from "cos-js-sdk-v5";
import type { deliverableFileKinds } from "@/config/business";
import { messages } from "@/config/messages";
import { routes } from "@/config/routes";
import { uploadPolicy, uploadScenes, type UploadScene } from "@/config/upload";
import type { FileState } from "./queries";
import { rejectionOf } from "./rules";
import type { UploadTicket } from "./upload";

/**
 * 浏览器端的上传队列：申请凭证、直传 COS、暂停、断网自动续传、续签凭证、等待校验结果。
 * 已传的分块由 COS 保存，中断后只补传缺少的部分；刷新页面后重选同一文件也一样（handoff 14.2）。
 */
export type UploadState =
  | "queued"
  | "uploading"
  | "paused"
  /** 网络中断，恢复后自动继续 */
  | "offline"
  | "verifying"
  | "done"
  /** 可以重试的失败 */
  | "failed"
  /** 换文件才能解决的失败 */
  | "rejected";

export type UploadItem = {
  id: string;
  name: string;
  size: number;
  state: UploadState;
  /** 0 到 1 */
  progress: number;
  /** 字节每秒 */
  speed: number;
  /** 失败或被拒绝的原因 */
  message?: string;
  /** 服务端的文件编号 */
  fileId?: string;
  hasThumbnail: boolean;
};

/** 直接传到业务对象名下，不经过表单（handoff R6-03、R7-07）。 */
export type UploadTarget =
  | {
      inquiryId: string;
      /** 没有登录，凭上传许可操作 */
      permit: boolean;
    }
  | { deliverableId: string; kind: keyof typeof deliverableFileKinds; permit?: undefined };

type Entry = {
  item: UploadItem;
  file: File;
  /** 加入时选定的资料类别 */
  category?: string;
  cos?: COS;
  taskId?: string;
  ticket?: UploadTicket;
  /** 内容已全部传到 COS，只差通知服务端。此时重试不能再碰传输任务 */
  transferred?: boolean;
  /** 连续重试的次数，有进展后清零 */
  retries: number;
  failingSince?: number;
  timer?: ReturnType<typeof setTimeout>;
};

class ApiError extends Error {
  constructor(
    message: string,
    /** 0 表示网络不通 */
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, method: "GET" | "POST" | "DELETE", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(body !== undefined && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ApiError(messages.networkError, 0);
  }
  const result = (await response.json().catch(() => null)) as
    | { ok: true; data: T }
    | { ok: false; message: string }
    | null;
  if (!result) throw new ApiError(messages.unexpectedError, response.status);
  if (!result.ok) throw new ApiError(result.message, response.status);
  return result.data;
}

/** suffix 告诉服务端用哪种身份：带 permit=1 时只认上传许可，不看登录状态。 */
const createApi = (suffix: "" | "?permit=1") => ({
  create: (body: unknown) => call<UploadTicket>(`${routes.uploads}${suffix}`, "POST", body),
  renew: (id: string) =>
    call<NonNullable<UploadTicket["target"]>["credential"]>(
      `${routes.uploads}/${id}/credential${suffix}`,
      "POST",
    ),
  complete: (id: string) =>
    call<{ status: FileState["status"] }>(`${routes.uploads}/${id}/complete${suffix}`, "POST"),
  remove: (id: string) => call<null>(`${routes.uploads}/${id}${suffix}`, "DELETE"),
  states: (ids: string[]) =>
    call<FileState[]>(
      `${routes.uploads}?${new URLSearchParams({ ids: ids.join(","), ...(suffix && { permit: "1" }) })}`,
      "GET",
    ),
});

const isTemporary = (status: number) => status === 0 || status === 408 || status === 429 || status >= 500;

/** 凭证过期、分块任务失效都能靠重来一次解决，不需要用户处理。 */
const RECOVERABLE = /ExpiredToken|RequestTimeTooSkewed|Request has expired|NoSuchUpload|InvalidPart|BadDigest/;

function isRecoverable(error: COS.CosSdkError): boolean {
  if (isTemporary(error.statusCode ?? 0)) return true;
  return RECOVERABLE.test(`${error.code} ${error.message}`);
}

const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 15_000];
const POLL_INTERVAL_MS = 2_000;

export class UploadQueue {
  #entries: Entry[] = [];
  #snapshot: readonly UploadItem[] = [];
  readonly #listeners = new Set<() => void>();
  readonly #scene: UploadScene;
  /** 用到时才生成：组件可能先在服务端渲染一次 */
  #draftId?: string;
  #poll?: ReturnType<typeof setTimeout>;

  readonly #target?: UploadTarget;
  readonly #api: ReturnType<typeof createApi>;

  constructor(scene: UploadScene, target?: UploadTarget) {
    this.#scene = scene;
    this.#target = target;
    this.#api = createApi(target?.permit ? "?permit=1" : "");
  }

  readonly getSnapshot = (): readonly UploadItem[] => this.#snapshot;
  readonly subscribe = (listener: () => void): (() => void) => {
    if (this.#listeners.size === 0) window.addEventListener("online", this.#onOnline);
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) window.removeEventListener("online", this.#onOnline);
    };
  };

  /** 还有文件没传完或没出校验结果，此时离开页面要提醒 */
  get busy(): boolean {
    return this.#entries.some(({ item }) =>
      ["queued", "uploading", "offline", "paused"].includes(item.state),
    );
  }

  add(files: readonly File[], category?: string): void {
    for (const file of files) {
      const { name, size, lastModified } = file;
      const duplicate = this.#entries.some(
        ({ file: other }) =>
          other.name === name && other.size === size && other.lastModified === lastModified,
      );
      if (duplicate) continue;
      const reason = rejectionOf(this.#scene, file) ?? this.#overLimit();
      const item: UploadItem = {
        id: crypto.randomUUID(),
        name,
        size,
        state: reason ? "rejected" : "queued",
        progress: 0,
        speed: 0,
        hasThumbnail: false,
        ...(reason && { message: reason }),
      };
      this.#entries.push({ item, file, category, retries: 0 });
    }
    this.#changed();
    this.#startNext();
  }

  pause(id: string): void {
    const entry = this.#find(id, ["uploading", "offline", "queued"]);
    if (!entry) return;
    clearTimeout(entry.timer);
    if (entry.taskId) entry.cos?.pauseTask(entry.taskId);
    this.#update(entry, { state: "paused", speed: 0 });
    this.#startNext();
  }

  /** 继续暂停的，或重试失败的。只补传缺少的分块 */
  resume(id: string): void {
    const entry = this.#find(id, ["paused", "failed"]);
    if (!entry) return;
    entry.retries = 0;
    entry.failingSince = undefined;
    this.#update(entry, { state: "queued", message: undefined });
    this.#startNext();
  }

  remove(id: string): void {
    const entry = this.#find(id);
    if (!entry) return;
    this.#release(entry);
    this.#entries = this.#entries.filter((other) => other !== entry);
    // 服务端即使没收到，也会在 24 小时后清理
    if (entry.ticket) void this.#api.remove(entry.ticket.fileId).catch(() => undefined);
    this.#changed();
    this.#startNext();
  }

  /** 离开页面时停止传输。已传的分块保留，下次重选同一文件可以接着传 */
  stop(): void {
    clearTimeout(this.#poll);
    for (const entry of this.#entries) this.#release(entry);
  }

  #overLimit(): string | null {
    const { maxCount } = uploadScenes[this.#scene];
    const used = this.#entries.filter(({ item }) => item.state !== "rejected").length;
    return used >= maxCount ? `最多上传 ${maxCount} 个文件，请先移除不需要的再添加。` : null;
  }

  #release(entry: Entry): void {
    clearTimeout(entry.timer);
    if (entry.taskId) entry.cos?.pauseTask(entry.taskId);
    entry.taskId = undefined;
    entry.cos = undefined;
    entry.transferred = false;
  }

  #find(id: string, states?: readonly UploadState[]): Entry | undefined {
    const entry = this.#entries.find(({ item }) => item.id === id);
    return entry && (!states || states.includes(entry.item.state)) ? entry : undefined;
  }

  #isActive(entry: Entry): boolean {
    return this.#entries.includes(entry) && entry.item.state === "uploading";
  }

  #update(entry: Entry, patch: Partial<UploadItem>): void {
    entry.item = { ...entry.item, ...patch };
    this.#changed();
  }

  #changed(): void {
    this.#snapshot = this.#entries.map(({ item }) => item);
    for (const listener of this.#listeners) listener();
  }

  readonly #onOnline = (): void => {
    for (const entry of this.#entries) {
      if (entry.item.state !== "offline") continue;
      clearTimeout(entry.timer);
      this.#update(entry, { state: "queued" });
    }
    this.#startNext();
  };

  #startNext(): void {
    let running = this.#entries.filter(({ item }) => item.state === "uploading").length;
    for (const entry of this.#entries) {
      if (running >= uploadPolicy.parallelFiles) return;
      if (entry.item.state !== "queued") continue;
      running += 1;
      this.#update(entry, { state: "uploading", message: undefined });
      void this.#run(entry).catch((error: unknown) => this.#fail(entry, error));
    }
  }

  /** 告诉服务端文件归在哪里。 */
  #destination(entry: Entry) {
    const target = this.#target;
    if (!target) return { scene: this.#scene, draftId: (this.#draftId ??= crypto.randomUUID()) };
    if ("deliverableId" in target) return { deliverableId: target.deliverableId, kind: target.kind };
    return { inquiryId: target.inquiryId, category: entry.category };
  }

  async #run(entry: Entry): Promise<void> {
    entry.ticket ??= await this.#api.create({
      ...this.#destination(entry),
      name: entry.file.name,
      size: entry.file.size,
      modifiedAt: entry.file.lastModified,
    });
    if (!this.#isActive(entry)) return;
    this.#update(entry, { fileId: entry.ticket.fileId });
    if (entry.ticket.target) {
      if (!entry.transferred) await this.#transfer(entry, entry.ticket.target);
      // 先记下已传完，再看有没有被暂停：恰好在传完时暂停，继续后也不会重传
      entry.transferred = true;
      if (!this.#isActive(entry)) return;
      this.#update(entry, { progress: 1, speed: 0 });
      await this.#api.complete(entry.ticket.fileId);
    }
    if (!this.#isActive(entry)) return;
    this.#update(entry, { state: "verifying", progress: 1, speed: 0 });
    this.#startNext();
    this.#schedulePoll();
  }

  /** 把文件传到 COS。暂停时一直不返回，由 pause 改变状态；继续时会重新进入。 */
  async #transfer(entry: Entry, target: NonNullable<UploadTicket["target"]>): Promise<void> {
    const { cos, taskId } = entry;
    const task = cos?.getTaskList().find(({ id }) => id === taskId);
    // SDK 只能重启这两种状态的任务，其他状态调用后不会有任何回应
    if (cos && taskId && (task?.state === "paused" || task?.state === "error")) {
      // 让 SDK 接着做，不必重新计算已传分块的校验值
      return new Promise((resolve, reject) => {
        this.#settle.set(entry, { resolve, reject });
        cos.restartTask(taskId);
      });
    }
    const { default: CosClient } = await import("cos-js-sdk-v5");
    if (!this.#isActive(entry)) return;
    entry.cos = this.#createClient(CosClient, entry, target);
    return new Promise((resolve, reject) => {
      this.#settle.set(entry, { resolve, reject });
      void entry.cos!.uploadFile(
        {
          Bucket: target.bucket,
          Region: target.region,
          Key: target.key,
          Body: entry.file,
          SliceSize: uploadPolicy.multipartThresholdBytes,
          ChunkSize: uploadPolicy.chunkBytes,
          AsyncLimit: uploadPolicy.parallelChunks,
          Headers: { "Content-Type": target.contentType },
          onTaskReady: (taskId) => {
            entry.taskId = taskId;
          },
          onProgress: ({ percent, speed }) => {
            if (!this.#isActive(entry)) return;
            entry.retries = 0;
            entry.failingSince = undefined;
            // 全部传完后还要合并和通知服务端，先停在 99%
            this.#update(entry, { progress: Math.min(percent, 0.99), speed });
          },
        },
        (error) => {
          const settle = this.#settle.get(entry);
          if (error) settle?.reject(error);
          else settle?.resolve();
        },
      );
    });
  }
  readonly #settle = new WeakMap<Entry, { resolve: () => void; reject: (error: unknown) => void }>();

  #createClient(
    CosClient: typeof COS,
    entry: Entry,
    target: NonNullable<UploadTicket["target"]>,
  ): COS {
    let credential = target.credential;
    let isFirst = true;
    return new CosClient({
      ...(target.local && { Domain: target.local.domain, Protocol: target.local.protocol }),
      ChunkParallelLimit: uploadPolicy.parallelChunks,
      ProgressInterval: 500,
      /** 每个分块带校验值，传输中损坏会被 COS 拒绝并重传 */
      UploadCheckContentMd5: true,
      Timeout: 120_000,
      // SDK 在凭证剩余不足一分钟时再次调用，这时续签
      getAuthorization: (_options, callback) => {
        const reuse = isFirst;
        isFirst = false;
        void (async () => {
          if (!reuse) credential = await this.#api.renew(entry.ticket!.fileId);
          callback({
            TmpSecretId: credential.secretId,
            TmpSecretKey: credential.secretKey,
            SecurityToken: credential.sessionToken,
            StartTime: credential.startTime,
            ExpiredTime: credential.expiredTime,
          });
        })().catch((error: unknown) => this.#settle.get(entry)?.reject(error));
      },
    });
  }

  #fail(entry: Entry, error: unknown): void {
    if (!this.#isActive(entry)) return;
    const fromServer = error instanceof ApiError;
    const recoverable = fromServer
      ? isTemporary(error.status)
      : isRecoverable(error as COS.CosSdkError);
    if (!recoverable) {
      // 服务端明确拒绝的，换文件才有用；COS 拒绝的，丢弃本次任务后可以重试
      this.#release(entry);
      if (!fromServer || error.status === 404) entry.ticket = undefined;
      const isFinal = fromServer && error.status === 400;
      this.#update(entry, {
        state: isFinal ? "rejected" : "failed",
        speed: 0,
        message: fromServer ? error.message : "存储服务拒绝了这次上传，请重试。",
      });
      return this.#startNext();
    }
    // 续签凭证失败时 SDK 的任务还停在等待中，先统一停下，之后才能重新开始
    if (entry.taskId) entry.cos?.pauseTask(entry.taskId);
    entry.failingSince ??= Date.now();
    if (Date.now() - entry.failingSince > uploadPolicy.autoResumeMinutes * 60_000) {
      this.#update(entry, {
        state: "failed",
        speed: 0,
        message: "网络长时间没有恢复。已上传的部分还在，点“重试”接着传。",
      });
      return this.#startNext();
    }
    const delay = RETRY_DELAYS_MS[Math.min(entry.retries, RETRY_DELAYS_MS.length - 1)]!;
    entry.retries += 1;
    this.#update(entry, { state: "offline", speed: 0 });
    entry.timer = setTimeout(() => {
      if (entry.item.state !== "offline") return;
      this.#update(entry, { state: "queued" });
      this.#startNext();
    }, delay);
    this.#startNext();
  }

  #schedulePoll(): void {
    clearTimeout(this.#poll);
    this.#poll = setTimeout(() => void this.#pollStates(), POLL_INTERVAL_MS);
  }

  async #pollStates(): Promise<void> {
    const waiting = this.#entries.filter(({ item }) => item.state === "verifying");
    if (waiting.length === 0) return;
    try {
      const states = await this.#api.states(waiting.map(({ ticket }) => ticket!.fileId));
      for (const entry of waiting) {
        const state = states.find(({ id }) => id === entry.ticket!.fileId);
        if (state?.status === "available") {
          this.#release(entry);
          this.#update(entry, { state: "done", hasThumbnail: state.hasThumbnail });
        } else if (state?.status === "rejected") {
          this.#release(entry);
          this.#update(entry, { state: "rejected", message: state.rejectReason ?? undefined });
        } else if (!state) {
          this.#release(entry);
          this.#update(entry, { state: "failed", message: messages.targetNotFound });
        }
      }
    } catch {
      // 查询失败下次再问，不影响已经传完的文件
    }
    this.#schedulePoll();
  }
}
