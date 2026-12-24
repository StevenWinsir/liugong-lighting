"use client";

import { useState } from "react";
import { ImageViewer, type ViewerItem } from "@/components/business/image-viewer";
import { Button } from "@/components/ui/button";

export function ViewerDemo({ items }: { items: readonly ViewerItem[] }) {
  const [index, setIndex] = useState<number | null>(null);
  return (
    <>
      <Button variant="secondary" onClick={() => setIndex(0)}>
        打开图片查看器
      </Button>
      <ImageViewer items={items} index={index} onIndexChange={setIndex} />
    </>
  );
}
