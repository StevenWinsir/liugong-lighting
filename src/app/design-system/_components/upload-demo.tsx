"use client";

import { useState } from "react";
import { UploadPanel, type UploadPanelItem } from "@/components/business/upload-panel";

const samples: readonly UploadPanelItem[] = [
  { id: "1", name: "立面图.dwg", state: "queued", progress: 0, detail: "12 MB" },
  {
    id: "2",
    name: "现场照片.zip",
    state: "uploading",
    progress: 0.42,
    detail: "42% · 共 320 MB · 3.1 MB/秒 · 约剩 1 分钟",
  },
  { id: "3", name: "夜景视频.mp4", state: "paused", progress: 0.6, detail: "60% · 共 180 MB" },
  { id: "4", name: "模型.skp", state: "offline", progress: 0.35, detail: "35% · 共 96 MB" },
  { id: "5", name: "总平面图.pdf", state: "verifying", progress: 1, detail: "8.4 MB" },
  { id: "6", name: "任务书.pdf", state: "done", progress: 1, detail: "1.2 MB" },
  {
    id: "7",
    name: "节点详图.dxf",
    state: "failed",
    progress: 0.8,
    detail: "80% · 共 45 MB",
    message: "网络长时间没有恢复。已上传的部分还在，点“重试”接着传。",
  },
  {
    id: "8",
    name: "安装程序.exe",
    state: "rejected",
    progress: 0,
    detail: "3 MB",
    message: "不支持这种格式，请上传 jpg、png、pdf 文件。",
  },
];

/** 八种状态的样子。移除可以点，其余按钮只作展示。 */
export function UploadPanelDemo() {
  const [items, setItems] = useState(samples);
  const ignore = () => {};
  return (
    <UploadPanel
      hint="支持 jpg、png、pdf。单个文件不超过 500 MB，最多 20 个。"
      accept=".jpg,.jpeg,.png,.pdf"
      items={items}
      onAdd={ignore}
      onPause={ignore}
      onResume={ignore}
      onRemove={(id) => setItems((current) => current.filter((item) => item.id !== id))}
    />
  );
}
