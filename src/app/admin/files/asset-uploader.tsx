"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";
import { FileUploader } from "../../_components/file-uploader";

/** 有新文件通过校验后刷新下方列表。 */
export function AssetUploader() {
  const router = useRouter();
  const count = useRef(0);
  return (
    <FileUploader
      scene="workAsset"
      onFinished={({ length }) => {
        if (length > count.current) router.refresh();
        count.current = length;
      }}
    />
  );
}
