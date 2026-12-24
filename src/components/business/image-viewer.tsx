"use client";

import { ChevronLeft, ChevronRight, Maximize, Minimize, Shrink, X, ZoomIn, ZoomOut } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { cn } from "../cn";
import { Picture, type ResponsiveImage } from "../picture";
import { Button } from "../ui/button";
import {
  displayWidth,
  fitSize,
  fitView,
  maxScale,
  settle,
  zoomAt,
  zoomStep,
  type Point,
  type Size,
  type View,
} from "./zoom";

export type ViewerItem = {
  id: string;
  /** 顶部显示的名称，例如“ZM-201 正立面灯具布置图” */
  title: string;
  /** 名称下面的说明，例如版权声明 */
  note?: string;
  alt: string;
  image: ResponsiveImage;
};

/**
 * 全屏图片查看器：双指或滚轮缩放、拖动、双击放大、键盘操作（handoff R5-04）。
 * index 为 null 时关闭。放大后自动换用更清晰的图。
 */
export function ImageViewer({
  items,
  index,
  onIndexChange,
}: {
  items: readonly ViewerItem[];
  index: number | null;
  onIndexChange: (index: number | null) => void;
}) {
  const item = index === null ? undefined : items[index];
  /** 打开前的焦点。关闭后要还回去，键盘用户才不会从页首重新找起 */
  const opener = useRef<Element>(null);
  return (
    <Primitive.Root open={Boolean(item)} onOpenChange={(open) => !open && onIndexChange(null)}>
      <Primitive.Portal>
        <Primitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current instanceof HTMLElement) opener.current.focus();
          }}
          className="surface-inverse fixed inset-0 z-50 flex flex-col outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in"
        >
          {item && index !== null ? (
            <Viewer
              key={item.id}
              item={item}
              position={items.length > 1 ? `${index + 1} / ${items.length}` : undefined}
              onPrevious={index > 0 ? () => onIndexChange(index - 1) : undefined}
              onNext={index < items.length - 1 ? () => onIndexChange(index + 1) : undefined}
            />
          ) : (
            <Primitive.Title className="sr-only">图片查看</Primitive.Title>
          )}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}

function Viewer({
  item,
  position,
  onPrevious,
  onNext,
}: {
  item: ViewerItem;
  position?: string;
  onPrevious?: () => void;
  onNext?: () => void;
}) {
  const [stageElement, setStageElement] = useState<HTMLDivElement | null>(null);
  const [stage, setStage] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<View>(fitView);
  const pointers = useRef(new Map<number, Point>());
  /** 上一次轻点的时间和位置，用来识别双击；手指移动过就不算轻点 */
  const lastTap = useRef<Point & { time: number }>(undefined);
  const pressed = useRef<Point>(undefined);

  const fit = fitSize(item.image, stage);
  const max = maxScale(item.image, fit);
  const shown = settle(view, fit, stage, max);

  useEffect(() => {
    if (!stageElement) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setStage({ width, height });
    });
    observer.observe(stageElement);
    return () => observer.disconnect();
  }, [stageElement]);

  const zoom = useCallback(
    (factor: number, at?: Point, move?: Point) => {
      const fit = fitSize(item.image, stage);
      const limits = { fit, stage, max: maxScale(item.image, fit) };
      const center = { x: stage.width / 2, y: stage.height / 2 };
      setView((current) =>
        zoomAt(settle(current, fit, stage, limits.max), factor, at ?? center, limits, move),
      );
    },
    [item.image, stage],
  );

  // React 的滚轮事件不能阻止浏览器自己的缩放和滚动，所以直接绑定
  useEffect(() => {
    if (!stageElement) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = stageElement.getBoundingClientRect();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      const delta = Math.max(-100, Math.min(100, event.deltaY * lines));
      zoom(Math.exp(-delta / (event.ctrlKey ? 100 : 300)), {
        x: event.clientX - box.left,
        y: event.clientY - box.top,
      });
    };
    stageElement.addEventListener("wheel", onWheel, { passive: false });
    return () => stageElement.removeEventListener("wheel", onWheel);
  }, [stageElement, zoom]);

  const pointOf = (event: PointerEvent): Point => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, pointOf(event));
    pressed.current = pointers.current.size === 1 ? pointOf(event) : undefined;
  }

  function onPointerMove(event: PointerEvent) {
    const from = pointers.current.get(event.pointerId);
    if (!from) return;
    const to = pointOf(event);
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, to);
    if (pressed.current && distance(pressed.current, to) > 10) pressed.current = undefined;
    if (other) {
      const before = middle(from, other);
      const after = middle(to, other);
      const factor = distance(to, other) / Math.max(1, distance(from, other));
      zoom(factor, before, { x: after.x - before.x, y: after.y - before.y });
    } else {
      zoom(1, from, { x: to.x - from.x, y: to.y - from.y });
    }
  }

  function onPointerEnd(event: PointerEvent) {
    if (!pointers.current.delete(event.pointerId)) return;
    const at = pressed.current;
    pressed.current = undefined;
    if (!at || event.type !== "pointerup") return;
    const previous = lastTap.current;
    if (previous && event.timeStamp - previous.time < 350 && distance(previous, at) < 40) {
      lastTap.current = undefined;
      if (shown.scale > 1.01) setView(fitView);
      else zoom(Math.min(max, 4), at);
    } else {
      lastTap.current = { ...at, time: event.timeStamp };
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = keyActions[event.key];
    if (!action) return;
    const zoomed = shown.scale > 1.01;
    if (action === "in") zoom(zoomStep);
    else if (action === "out") zoom(1 / zoomStep);
    else if (action === "fit") setView(fitView);
    else if (zoomed) zoom(1, undefined, action);
    else if (action.x > 0) onPrevious?.();
    else if (action.x < 0) onNext?.();
    event.preventDefault();
  }

  return (
    <div className="flex min-h-0 grow flex-col" onKeyDown={onKeyDown}>
      <div className="flex items-start gap-2 border-b border-inverse-border py-2 pr-2 pl-4">
        <div className="min-w-0 grow py-2">
          <Primitive.Title className="text-base leading-6 font-medium">{item.title}</Primitive.Title>
          {item.note ? <p className="text-sm">{item.note}</p> : null}
        </div>
        <FullscreenButton />
        <Primitive.Close asChild>
          <ToolButton label="关闭">
            <X aria-hidden className="size-5" />
          </ToolButton>
        </Primitive.Close>
      </div>

      <div
        ref={setStageElement}
        data-viewer-stage
        data-scale={shown.scale.toFixed(2)}
        className={cn(
          "relative min-h-0 grow touch-none overflow-hidden select-none",
          shown.scale > 1.01 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
        )}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        {fit.width > 0 ? (
          <div
            className="absolute top-0 left-0"
            // 直接改宽高而不是整体缩放，放大后线条和文字才清晰
            style={{
              width: fit.width * shown.scale,
              height: fit.height * shown.scale,
              transform: `translate3d(${shown.x}px, ${shown.y}px, 0)`,
            }}
          >
            <Picture
              image={item.image}
              alt={item.alt}
              sizes={`${displayWidth(fit, shown.scale)}px`}
              priority
              draggable={false}
              className="size-full max-w-none"
            />
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-1 border-t border-inverse-border p-2">
        <ToolButton label="上一张" onClick={onPrevious} disabled={!onPrevious}>
          <ChevronLeft aria-hidden className="size-5" />
        </ToolButton>
        {position ? <span className="px-1 text-sm tabular-nums">{position}</span> : null}
        <ToolButton label="下一张" onClick={onNext} disabled={!onNext}>
          <ChevronRight aria-hidden className="size-5" />
        </ToolButton>
        <span aria-hidden className="mx-2 h-6 w-px bg-inverse-border" />
        <ToolButton
          label="缩小"
          onClick={() => zoom(1 / zoomStep)}
          disabled={shown.scale <= 1.01}
        >
          <ZoomOut aria-hidden className="size-5" />
        </ToolButton>
        <ToolButton label="适合屏幕" onClick={() => setView(fitView)} disabled={shown.scale <= 1.01}>
          <Shrink aria-hidden className="size-5" />
        </ToolButton>
        <ToolButton label="放大" onClick={() => zoom(zoomStep)} disabled={shown.scale >= max - 0.01}>
          <ZoomIn aria-hidden className="size-5" />
        </ToolButton>
      </div>
    </div>
  );
}

function ToolButton({ label, children, ...props }: ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className="text-on-inverse enabled:hover:bg-inverse-raised"
      {...props}
    >
      {children}
    </Button>
  );
}

/** 浏览器自身的全屏，连地址栏一起隐藏。iPhone 不支持网页全屏，那里不显示这个按钮。 */
function FullscreenButton() {
  const supported = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenEnabled, () => false);
  const active = useSyncExternalStore(
    subscribeFullscreen,
    () => document.fullscreenElement !== null,
    () => false,
  );
  // 关闭查看器或切换图片时退出全屏，不把用户留在全屏的普通页面里
  useEffect(
    () => () => {
      if (document.fullscreenElement && !document.querySelector("[data-viewer-stage]")) {
        void document.exitFullscreen();
      }
    },
    [],
  );
  if (!supported) return null;
  return (
    <ToolButton
      label={active ? "退出全屏" : "全屏"}
      onClick={() =>
        void (active ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(
          () => undefined,
        )
      }
    >
      {active ? <Minimize aria-hidden className="size-5" /> : <Maximize aria-hidden className="size-5" />}
    </ToolButton>
  );
}

function subscribeFullscreen(notify: () => void) {
  document.addEventListener("fullscreenchange", notify);
  return () => document.removeEventListener("fullscreenchange", notify);
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** 方向键：放大时移动画面，没有放大时左右切换图片。 */
const keyActions: Record<string, "in" | "out" | "fit" | Point> = {
  "+": "in",
  "=": "in",
  "-": "out",
  "0": "fit",
  ArrowLeft: { x: 80, y: 0 },
  ArrowRight: { x: -80, y: 0 },
  ArrowUp: { x: 0, y: 80 },
  ArrowDown: { x: 0, y: -80 },
};
