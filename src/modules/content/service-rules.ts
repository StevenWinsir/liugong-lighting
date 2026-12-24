import { z } from "zod";
import { absoluteTerms } from "@/config/wording";

/** 服务项和常见问题的填写规则（R6-09），浏览器和服务端共用。 */

const wording = (value: string) => absoluteTerms.exec(value)?.[0];
/** 官网能看到的文字，不能用绝对化用语（handoff 8.2、16.2） */
const text = (label: string, max: number) =>
  z
    .string({ error: `请填写${label}` })
    .trim()
    .max(max, `${label}最多 ${max} 个字`)
    .refine((value) => !wording(value), {
      error: ({ input }) => `不能使用绝对化用语“${wording(String(input))}”`,
    });
const required = (label: string, max: number) => text(label, max).min(1, `请填写${label}`);

/** 每行一条，空行忽略 */
const lines = (label: string, max: number) =>
  text(label, 2000)
    .default("")
    .transform((value) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(100, `${label}每行最多 100 个字`)).max(max, `${label}最多 ${max} 行`));

/** 页面打开时的版本，保存时比对 */
const revision = z.string().min(1).max(50);

export const serviceSchema = z.object({
  serviceId: z.uuid(),
  revision,
  name: required("名称", 50),
  summary: required("一句话说明", 200),
  body: text("正文", 5000).default(""),
  receives: lines("您会拿到", 12),
  suitableFor: lines("适合这些情况", 12),
  materials: lines("需要准备的资料", 12),
  duration: text("需要多长时间", 300).default(""),
  sortOrder: z.coerce.number({ error: "排序要填整数" }).int("排序要填整数").min(0).max(10_000),
  isPublished: z.boolean(),
});
export type ServiceInput = z.output<typeof serviceSchema>;

export const faqSchema = z.object({
  /** 新增时为空 */
  faqId: z.uuid().nullable(),
  revision: revision.nullable(),
  question: required("问题", 200),
  answer: required("回答", 2000),
  sortOrder: z.coerce.number({ error: "排序要填整数" }).int("排序要填整数").min(0).max(10_000),
  isPublished: z.boolean(),
});
export type FaqInput = z.output<typeof faqSchema>;
export const faqDeleteSchema = z.object({ faqId: z.uuid() });
