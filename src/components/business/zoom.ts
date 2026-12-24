/** 图片查看器的缩放和移动计算。scale 为 1 表示整张图刚好放进屏幕，x、y 是图片左上角的位置。 */

export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type View = Point & { scale: number };

export const fitView: View = { scale: 1, x: 0, y: 0 };
/** 按一次按钮或键盘放大的倍数 */
export const zoomStep = 1.6;

/** 整张图放进可视区域时的大小。 */
export function fitSize(image: Size, stage: Size): Size {
  if (!image.width || !image.height) return { width: 0, height: 0 };
  const ratio = Math.min(stage.width / image.width, stage.height / image.height);
  return { width: image.width * ratio, height: image.height * ratio };
}

/** 至少能放大到 4 倍；大图能放大到原始尺寸，图纸上的小字才看得清。 */
export const maxScale = (image: Size, fit: Size) =>
  fit.width > 0 ? Math.max(4, image.width / fit.width) : 1;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 比可视区域小就居中，比它大就不能拖出边界。 */
const place = (offset: number, length: number, available: number) =>
  length <= available ? (available - length) / 2 : clamp(offset, available - length, 0);

export function settle({ scale, x, y }: View, fit: Size, stage: Size, max: number): View {
  const settled = clamp(scale, 1, max);
  return {
    scale: settled,
    x: place(x, fit.width * settled, stage.width),
    y: place(y, fit.height * settled, stage.height),
  };
}

/** 以某一点为中心缩放，这一点上的内容位置不变。move 是双指同时移动的距离。 */
export function zoomAt(
  view: View,
  factor: number,
  at: Point,
  limits: { fit: Size; stage: Size; max: number },
  move: Point = { x: 0, y: 0 },
): View {
  const scale = clamp(view.scale * factor, 1, limits.max);
  const applied = scale / view.scale;
  return settle(
    {
      scale,
      x: at.x + move.x - (at.x - view.x) * applied,
      y: at.y + move.y - (at.y - view.y) * applied,
    },
    limits.fit,
    limits.stage,
    limits.max,
  );
}

/** 图片显示得越大，加载越清晰的尺寸。按倍数分档，缩放过程中不会反复请求。 */
export const displayWidth = (fit: Size, scale: number) =>
  Math.ceil(fit.width * 2 ** Math.ceil(Math.log2(Math.max(1, scale)) - 1e-6));
