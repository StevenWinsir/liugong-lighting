import { z } from "zod";
import { uploadScenes, type FileFormat, type UploadScene } from "@/config/upload";

/** 浏览器和服务端共用的上传规则。浏览器里的检查只为尽早提示，以服务端为准。 */

const aliases: Record<string, FileFormat> = { jpeg: "jpg" };

/** 文件名对应的格式，统一小写；没有扩展名时为空字符串。 */
export function formatOf(fileName: string): string {
  const extension = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? "";
  return aliases[extension] ?? extension;
}

const UNITS = ["B", "KB", "MB", "GB"] as const;
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${Number(value.toFixed(value < 10 && unit > 0 ? 1 : 0))} ${UNITS[unit]}`;
}

/** 不符合该场景的要求时返回原因，符合返回 null。 */
export function rejectionOf(
  scene: UploadScene,
  { name, size }: { name: string; size: number },
): string | null {
  const { formats, maxBytes }: { formats: readonly string[]; maxBytes: number } = uploadScenes[scene];
  if (!formats.includes(formatOf(name))) {
    return `不支持这种格式，请上传 ${formats.join("、")} 文件。`;
  }
  if (size <= 0) return "这是一个空文件，请检查后重新选择。";
  if (size > maxBytes) {
    return `文件有 ${formatBytes(size)}，超过 ${formatBytes(maxBytes)} 的上限，请压缩或拆分后上传。`;
  }
  return null;
}

/** 控制字符、路径分隔符，以及能让文件名倒着显示、伪装扩展名的方向控制符。 */
const UNSAFE_NAME = /[\p{Cc}\p{Bidi_Control}/\\]/gu;

const fileName = z
  .string()
  .transform((name) => name.normalize("NFC").replace(UNSAFE_NAME, "_").trim())
  .pipe(z.string().min(1, "文件没有名称").max(255, "文件名太长，请缩短到 255 个字以内"));

const sceneNames = Object.keys(uploadScenes) as [UploadScene, ...UploadScene[]];

/** 描述一个待上传文件的字段。业务模块直接把文件传到业务对象名下时，用它组成自己的规则。 */
export const uploadFileFields = {
  name: fileName,
  size: z.number().int().nonnegative(),
  /** 文件修改时间，毫秒 */
  modifiedAt: z.number().int().min(0).max(8.64e15),
};
export type UploadFileInput = { name: string; size: number; modifiedAt: number };

const checkLimits = (scene: UploadScene, input: UploadFileInput, context: z.RefinementCtx) => {
  const reason = rejectionOf(scene, input);
  if (reason) context.addIssue({ code: "custom", path: ["name"], message: reason });
};

/** 给业务模块的上传规则加上该用途的格式和大小限制。用途取决于输入时，传入判断函数。 */
export const withUploadLimits = <S extends z.ZodType<UploadFileInput>>(
  scene: UploadScene | ((input: z.output<S>) => UploadScene),
  schema: S,
) =>
  schema.superRefine((input, context) =>
    checkLimits(typeof scene === "function" ? scene(input as z.output<S>) : scene, input, context),
  );

export const createUploadSchema = z
  .object({
    scene: z.enum(sceneNames),
    /** 表单编号，由页面生成。同一张表单里的文件一起计数 */
    draftId: z.uuid(),
    ...uploadFileFields,
  })
  .superRefine((input, context) => checkLimits(input.scene, input, context));
export type CreateUploadInput = z.output<typeof createUploadSchema>;

export const fileIdSchema = z.uuid();

/** 一次最多查询这么多个文件的状态，与各场景的数量上限一致。 */
const maxCount = Math.max(...Object.values(uploadScenes).map((scene) => scene.maxCount));
export const fileIdsSchema = z.array(fileIdSchema).min(1).max(maxCount);
