import { drawingTypes, type deliverableTypes } from "@/config/business";
import { getEnv } from "@/config/env";
import type { UploadScene } from "@/config/upload";

/** 录入命令和后台共用的素材规则。 */

/** 图纸和照片的压缩方式、尺寸不同，上传时就分开（handoff R5-04）。 */
export const isDrawing = (type: keyof typeof deliverableTypes) => drawingTypes.includes(type);
export const assetScene = (type: keyof typeof deliverableTypes): UploadScene =>
  isDrawing(type) ? "workDrawing" : "workAsset";

/** 素材来源或授权里出现这些字样的是占位内容，正式环境拒绝使用（handoff 9.9 第 6 条）。 */
const PLACEHOLDER = /占位|演示/;
export const placeholderProblem = "含有占位或演示素材，不能进入正式环境";
export const hasForbiddenPlaceholder = (assets: readonly { source: string; license: string }[]) =>
  getEnv().APP_ENV === "production" &&
  assets.some(({ source, license }) => PLACEHOLDER.test(source + license));
