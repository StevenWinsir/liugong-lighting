"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DownloadLink } from "@/components/business/download-link";
import { UploadPanel } from "@/components/business/upload-panel";
import { fileHref } from "@/config/routes";
import { uploadScenes, type UploadScene } from "@/config/upload";
import {
  formatBytes,
  UploadQueue,
  type UploadItem,
  type UploadTarget,
} from "@/modules/file/client";

const NO_ITEMS: readonly UploadItem[] = [];

/** 上传文件并显示进度。onFinished 给出已通过校验的文件编号，供表单提交时使用。 */
export function FileUploader({
  scene,
  target,
  category,
  onFinished,
  onPending,
}: {
  scene: UploadScene;
  /** 直接传到一条询单名下；不传时先归在表单里，提交时再认领 */
  target?: UploadTarget;
  /** 新加入的文件的资料类别，与 target 一起使用 */
  category?: string;
  onFinished?: (fileIds: string[], items: readonly UploadItem[]) => void;
  /** 有没有还没传完的文件。提交后不能再补文件的表单，用它拦住过早的提交 */
  onPending?: (pending: boolean) => void;
}) {
  const [queue] = useState(() => new UploadQueue(scene, target));
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot, () => NO_ITEMS);
  const { formats, maxBytes, maxCount } = uploadScenes[scene];

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (queue.busy) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      queue.stop();
    };
  }, [queue]);

  const finished = useMemo(
    () => items.flatMap(({ state, fileId }) => (state === "done" && fileId ? [fileId] : [])).join(),
    [items],
  );
  const report = useRef(onFinished);
  useEffect(() => {
    report.current = onFinished;
  });
  useEffect(() => {
    report.current?.(finished ? finished.split(",") : [], queue.getSnapshot());
  }, [finished, queue]);
  const pending = items.some(({ state }) => state !== "done" && state !== "rejected");
  const reportPending = useRef(onPending);
  useEffect(() => {
    reportPending.current = onPending;
  });
  useEffect(() => {
    reportPending.current?.(pending);
  }, [pending]);

  return (
    <UploadPanel
      hint={`支持 ${formats.join("、")}。单个文件不超过 ${formatBytes(maxBytes)}，最多 ${maxCount} 个。中断后重新选择同一个文件，会接着上次的进度。`}
      accept={formats.map((format) => (format === "jpg" ? ".jpg,.jpeg" : `.${format}`)).join()}
      items={items.map((item) => ({
        ...item,
        detail: describe(item),
        ...(item.state === "done" &&
          item.fileId &&
          // 凭许可只能上传，不能看缩略图和下载
          !target?.permit && {
            thumbnailSrc: item.hasThumbnail ? fileHref.thumbnail(item.fileId) : undefined,
            action: <DownloadLink href={fileHref.download(item.fileId)} name={item.name} />,
          }),
      }))}
      onAdd={(files) => queue.add(files, category)}
      onPause={(id) => queue.pause(id)}
      onResume={(id) => queue.resume(id)}
      onRemove={(id) => queue.remove(id)}
    />
  );
}

function describe({ state, size, progress, speed }: UploadItem): string {
  const total = formatBytes(size);
  if (!["uploading", "paused", "offline", "failed"].includes(state)) return total;
  const parts = [`${Math.floor(progress * 100)}%`, `共 ${total}`];
  if (state === "uploading" && speed > 0) {
    parts.push(`${formatBytes(speed)}/秒`, remaining((size * (1 - progress)) / speed));
  }
  return parts.join(" · ");
}

function remaining(seconds: number): string {
  if (seconds < 60) return "不到 1 分钟";
  return seconds < 3_600
    ? `约剩 ${Math.ceil(seconds / 60)} 分钟`
    : `约剩 ${(seconds / 3_600).toFixed(1)} 小时`;
}
