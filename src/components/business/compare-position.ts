const STEP = 5;
const LARGE_STEP = 20;

const clamp = (value: number) => Math.min(100, Math.max(0, value));

/** 键盘操作后的新位置（0 到 100）。不归滑块处理的按键返回 null，交还给浏览器。 */
export function positionFromKey(key: string, current: number): number | null {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return clamp(current - STEP);
    case "ArrowRight":
    case "ArrowUp":
      return clamp(current + STEP);
    case "PageDown":
      return clamp(current - LARGE_STEP);
    case "PageUp":
      return clamp(current + LARGE_STEP);
    case "Home":
      return 0;
    case "End":
      return 100;
    default:
      return null;
  }
}

/** 指针横坐标换算成位置。 */
export function positionFromPointer(clientX: number, box: { left: number; width: number }): number {
  return box.width > 0 ? clamp(((clientX - box.left) / box.width) * 100) : 0;
}
