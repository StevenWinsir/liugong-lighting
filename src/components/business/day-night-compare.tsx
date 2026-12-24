"use client";

import { MoveHorizontal } from "lucide-react";
import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { cn } from "../cn";
import { Picture, type ResponsiveImage } from "../picture";
import { positionFromKey, positionFromPointer } from "./compare-position";

/**
 * 日夜对比滑块：分界线左侧为白天，右侧为夜景。两张图必须同一机位、同一尺寸。
 *
 * 触摸：touch-action 为 pan-y，竖向手势由浏览器用来滚动页面，只有横向拖动才会移动滑块；
 * 按下时不立即跳动，否则手指经过图片滚动页面时画面会闪。轻点仍可直接定位。
 */
export function DayNightCompare({
  day,
  night,
  alt,
  sizes,
  className,
}: {
  day: ResponsiveImage;
  night: ResponsiveImage;
  /** 描述画面内容，例如“滨水度假酒店” */
  alt: string;
  sizes: string;
  className?: string;
}) {
  const [position, setPosition] = useState(50);
  const frame = useRef<HTMLDivElement>(null);

  function moveTo(event: { clientX: number }) {
    if (!frame.current) return;
    setPosition(positionFromPointer(event.clientX, frame.current.getBoundingClientRect()));
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.pointerType === "mouse") moveTo(event);
  }

  return (
    <div
      ref={frame}
      className={cn(
        "relative cursor-ew-resize touch-pan-y overflow-hidden rounded-card bg-inverse select-none",
        className,
      )}
      style={{ "--position": `${position}%` } as CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) moveTo(event);
      }}
      onClick={moveTo}
    >
      <Picture
        image={night}
        alt={`${alt}，夜景`}
        sizes={sizes}
        draggable={false}
        className="absolute inset-0 size-full object-cover"
      />
      <Picture
        image={day}
        alt={`${alt}，白天`}
        sizes={sizes}
        draggable={false}
        className="absolute inset-0 size-full object-cover [clip-path:inset(0_calc(100%-var(--position))_0_0)]"
      />
      <span aria-hidden className={cn(captionStyles, "left-3", position < 15 && "opacity-0")}>
        白天
      </span>
      <span aria-hidden className={cn(captionStyles, "right-3", position > 85 && "opacity-0")}>
        夜景
      </span>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${alt}日夜对比`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(position)}
        aria-valuetext={`白天占 ${Math.round(position)}%`}
        className="group absolute inset-y-0 left-(--position) flex w-11 -translate-x-1/2 items-center justify-center outline-none"
        onKeyDown={(event) => {
          const next = positionFromKey(event.key, position);
          if (next === null) return;
          event.preventDefault();
          setPosition(next);
        }}
      >
        <span aria-hidden className="absolute inset-y-0 w-0.5 bg-background" />
        <span
          aria-hidden
          className="relative flex size-11 items-center justify-center rounded-full bg-background text-heading outline-offset-2 outline-accent group-focus-visible:outline-3"
        >
          <MoveHorizontal className="size-5" />
        </span>
      </div>
    </div>
  );
}

const captionStyles =
  "pointer-events-none absolute top-3 rounded-control bg-scrim px-3 py-1 text-sm text-on-inverse transition-opacity";
