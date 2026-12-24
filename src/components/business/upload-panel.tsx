"use client";

import {
  CircleAlert,
  CircleCheck,
  CirclePause,
  CloudOff,
  FileText,
  Hourglass,
  Pause,
  Play,
  RotateCw,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import { useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { cn } from "../cn";
import { useReady } from "../form/use-ready";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

type UploadLook = { label: string; icon?: LucideIcon; tone?: string };

const looks = {
  queued: { label: "等待上传", icon: Hourglass },
  uploading: { label: "正在上传" },
  paused: { label: "已暂停", icon: CirclePause },
  offline: { label: "网络中断，恢复后自动继续", icon: CloudOff, tone: "text-warning" },
  verifying: { label: "已传完，正在检查文件" },
  done: { label: "已完成", icon: CircleCheck, tone: "text-success" },
  failed: { label: "上传失败", icon: CircleAlert, tone: "text-danger" },
  rejected: { label: "不能使用这个文件", icon: CircleAlert, tone: "text-danger" },
} as const satisfies Record<string, UploadLook>;

export type UploadPanelItem = {
  id: string;
  name: string;
  state: keyof typeof looks;
  /** 0 到 1 */
  progress: number;
  /** 大小、速度等补充说明 */
  detail: string;
  message?: string;
  thumbnailSrc?: string;
  /** 完成后的操作，例如下载 */
  action?: ReactNode;
};

/** 上传面板：选择或拖入文件，显示每个文件的进度、状态和可做的操作。只负责显示，传输由使用它的组件处理。 */
export function UploadPanel({
  hint,
  accept,
  items,
  onAdd,
  onPause,
  onResume,
  onRemove,
}: {
  hint: string;
  accept: string;
  items: readonly UploadPanelItem[];
  onAdd: (files: File[]) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const ready = useReady();
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [dragging, setDragging] = useState(false);

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    onAdd([...event.dataTransfer.files]);
  }

  return (
    <div>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center rounded-card border border-dashed px-6 py-8 text-center transition-colors",
          dragging ? "border-ring bg-hover" : "border-control bg-background",
        )}
      >
        <Button
          variant="secondary"
          disabled={!ready}
          aria-describedby={hintId}
          onClick={() => input.current?.click()}
        >
          <Upload aria-hidden className="size-5" />
          选择文件
        </Button>
        <p className="mt-3 hidden text-heading sm:block">也可以把文件拖到这里</p>
        <p id={hintId} className="mt-1 max-w-prose text-sm text-muted">
          {hint}
        </p>
        <input
          ref={input}
          type="file"
          multiple
          accept={accept}
          aria-label="选择要上传的文件"
          tabIndex={-1}
          className="sr-only"
          onChange={(event) => {
            onAdd([...(event.target.files ?? [])]);
            // 清空后可以再次选择同一个文件
            event.target.value = "";
          }}
        />
      </div>
      <p role="status" className="sr-only">
        {summarize(items)}
      </p>
      {items.length > 0 ? (
        <ul aria-label="上传列表" className="mt-4 grid gap-3">
          {items.map((item) => (
            <UploadRow
              key={item.id}
              item={item}
              onPause={() => onPause(item.id)}
              onResume={() => onResume(item.id)}
              onRemove={() => onRemove(item.id)}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** 读屏只播报数量变化，不播报每一次进度。 */
function summarize(items: readonly UploadPanelItem[]): string {
  if (items.length === 0) return "";
  const done = items.filter(({ state }) => state === "done").length;
  const failed = items.filter(({ state }) => state === "failed" || state === "rejected").length;
  return `共 ${items.length} 个文件，完成 ${done} 个${failed ? `，${failed} 个没有成功` : ""}`;
}

function UploadRow({
  item,
  onPause,
  onResume,
  onRemove,
}: {
  item: UploadPanelItem;
  onPause: () => void;
  onResume: () => void;
  onRemove: () => void;
}) {
  const { label, icon: Icon, tone }: UploadLook = looks[item.state];
  const percent = Math.floor(item.progress * 100);
  const showProgress = !["done", "rejected", "queued"].includes(item.state);
  const canPause = item.state === "uploading" || item.state === "offline";
  const canResume = item.state === "paused" || item.state === "failed";
  return (
    <li className="flex items-start gap-3 rounded-card border border-border bg-background p-4">
      <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface">
        {item.thumbnailSrc ? (
          <Image
            src={item.thumbnailSrc}
            alt=""
            width={48}
            height={48}
            unoptimized
            className="size-full object-cover"
          />
        ) : (
          <FileText aria-hidden className="size-6 text-muted" strokeWidth={1.5} />
        )}
      </div>
      <div className="min-w-0 grow">
        <p className="font-medium break-all text-heading">{item.name}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className={cn("inline-flex items-center gap-1", tone)}>
            {Icon ? <Icon aria-hidden className="size-4" /> : <Spinner className="size-4" />}
            {label}
          </span>
          <span className="text-muted tabular-nums">{item.detail}</span>
        </p>
        {item.message ? <p className="mt-1 text-sm text-danger">{item.message}</p> : null}
        {showProgress ? (
          <div
            role="progressbar"
            aria-label={`${item.name}的上传进度`}
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-hover"
          >
            <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
          </div>
        ) : null}
        {item.action ? <div className="-ml-3">{item.action}</div> : null}
      </div>
      <div className="-my-1 flex shrink-0">
        {canPause ? <RowButton icon={Pause} label="暂停" name={item.name} onClick={onPause} /> : null}
        {canResume ? (
          <RowButton
            icon={item.state === "failed" ? RotateCw : Play}
            label={item.state === "failed" ? "重试" : "继续"}
            name={item.name}
            onClick={onResume}
          />
        ) : null}
        <RowButton icon={X} label="移除" name={item.name} onClick={onRemove} />
      </div>
    </li>
  );
}

function RowButton({
  icon: Icon,
  label,
  name,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  name: string;
  onClick: () => void;
}) {
  return (
    <Button variant="ghost" size="icon" title={label} onClick={onClick}>
      <Icon aria-hidden className="size-5" />
      <span className="sr-only">
        {label}：{name}
      </span>
    </Button>
  );
}
