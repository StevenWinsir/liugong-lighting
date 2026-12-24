import { describe, expect, it } from "vitest";
import { displayWidth, fitSize, fitView, maxScale, settle, zoomAt } from "@/components/business/zoom";

const stage = { width: 400, height: 600 };
const image = { width: 4800, height: 3200 };
const fit = fitSize(image, stage);
const limits = { fit, stage, max: maxScale(image, fit) };

describe("图片查看器的缩放计算", () => {
  it("整张图放进屏幕并居中", () => {
    expect(fit.width).toBeCloseTo(400);
    expect(fit.height).toBeCloseTo(266.67, 1);
    expect(settle(fitView, fit, stage, limits.max).y).toBeCloseTo((600 - fit.height) / 2);
  });

  it("图纸能放大到原始尺寸，小图至少 4 倍", () => {
    expect(limits.max).toBeCloseTo(12);
    expect(maxScale({ width: 600, height: 400 }, fit)).toBe(4);
  });

  it("以手指位置为中心放大，手指下的内容不移动", () => {
    const start = settle(fitView, fit, stage, limits.max);
    const at = { x: 150, y: 300 };
    const next = zoomAt(start, 5, at, limits);
    const under = (view: typeof next) => [(at.x - view.x) / view.scale, (at.y - view.y) / view.scale];
    expect(under(next)[0]).toBeCloseTo(under(start)[0]!);
    expect(under(next)[1]).toBeCloseTo(under(start)[1]!);
  });

  it("缩放不超出范围，也不能把图拖出屏幕", () => {
    expect(zoomAt(fitView, 100, { x: 0, y: 0 }, limits).scale).toBe(limits.max);
    expect(zoomAt({ scale: 2, x: 0, y: 0 }, 0.01, { x: 0, y: 0 }, limits).scale).toBe(1);
    const dragged = zoomAt({ scale: 4, x: 0, y: 0 }, 1, { x: 0, y: 0 }, limits, { x: -9999, y: 9999 });
    expect(dragged.x).toBeCloseTo(stage.width - fit.width * 4);
    expect(dragged.y).toBe(0);
  });

  it("加载尺寸按倍数分档，尺寸未知时不出错", () => {
    expect(displayWidth(fit, 1)).toBe(400);
    expect(displayWidth(fit, 1.5)).toBe(800);
    expect(displayWidth(fit, 4)).toBe(1600);
    expect(fitSize({ width: 0, height: 0 }, stage)).toEqual({ width: 0, height: 0 });
    expect(maxScale(image, { width: 0, height: 0 })).toBe(1);
  });
});
