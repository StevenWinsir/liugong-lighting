"use client";

import { Expand } from "lucide-react";
import { useState } from "react";
import { ImageViewer, type ViewerItem } from "@/components/business/image-viewer";
import { cn } from "@/components/cn";
import { Picture } from "@/components/picture";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type GalleryItem = ViewerItem & {
  caption: string | null;
  /** 图纸完整显示，照片铺满画框 */
  isDrawing: boolean;
  isAiGenerated: boolean;
};
export type GalleryGroup = { key: string; label: string; items: readonly GalleryItem[] };

/** 成果图集：按成果类型分标签，点开后全屏查看，可以放大看清标注（handoff 9.8）。 */
export function WorkGallery({ groups }: { groups: readonly GalleryGroup[] }) {
  const [opened, setOpened] = useState<{ items: readonly GalleryItem[]; index: number }>();
  return (
    <>
      <Tabs defaultValue={groups[0]?.key}>
        <TabsList aria-label="成果类型">
          {groups.map(({ key, label }) => (
            <TabsTrigger key={key} value={key}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {groups.map(({ key, items }) => (
          <TabsContent key={key} value={key}>
            <ul className={cn("grid gap-4 lg:gap-6", items.length > 1 && "md:grid-cols-2")}>
              {items.map((item, index) => (
                <li key={item.id}>
                  <GalleryCard
                    item={item}
                    single={items.length === 1}
                    onOpen={() => setOpened({ items, index })}
                  />
                </li>
              ))}
            </ul>
          </TabsContent>
        ))}
      </Tabs>
      <ImageViewer
        items={opened?.items ?? []}
        index={opened?.index ?? null}
        onIndexChange={(index) =>
          setOpened((current) => (current && index !== null ? { ...current, index } : undefined))
        }
      />
    </>
  );
}

function GalleryCard({
  item,
  single,
  onOpen,
}: {
  item: GalleryItem;
  single: boolean;
  onOpen: () => void;
}) {
  return (
    <figure>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`放大查看${item.title}`}
        className="group relative block aspect-3/2 w-full overflow-hidden rounded-card border border-border bg-background"
      >
        <Picture
          image={item.image}
          alt={item.alt}
          sizes={
            single
              ? "(min-width: 1280px) 1200px, 100vw"
              : "(min-width: 1280px) 588px, (min-width: 768px) 50vw, 100vw"
          }
          className={cn("size-full", item.isDrawing ? "object-contain" : "object-cover")}
        />
        <span
          aria-hidden
          className="absolute right-3 bottom-3 flex size-11 items-center justify-center rounded-control bg-scrim text-on-inverse transition-colors group-hover:bg-inverse"
        >
          <Expand className="size-5" />
        </span>
        {item.isAiGenerated ? (
          <span className="absolute top-3 left-3 rounded-control bg-scrim px-3 py-1 text-sm text-on-inverse">
            AI 生成
          </span>
        ) : null}
      </button>
      <figcaption className="mt-3">
        <span className="block font-medium text-heading">{item.title}</span>
        {item.caption ? <span className="mt-1 block text-sm">{item.caption}</span> : null}
        {item.note ? <span className="mt-1 block text-sm text-muted">{item.note}</span> : null}
      </figcaption>
    </figure>
  );
}
