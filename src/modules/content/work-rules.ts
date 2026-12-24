import { z } from "zod";
import {
  assetPlacements,
  buildingTypes,
  deliverableTypes,
  workScoreItems,
  workScoreRange,
  workTypes,
} from "@/config/business";
import { absoluteTerms, deliveredTerms, sampleTerms } from "@/config/wording";

/** 作品的填写规则（handoff 第 9 章）。录入命令和 R6 的后台表单共用。 */

const keysOf = <T extends object>(value: T) => Object.keys(value) as [keyof T & string];

const text = (label: string, max: number) =>
  z
    .string({ error: `${label}要填文字` })
    .trim()
    .min(1, `请填写${label}`)
    .max(max, `${label}最多 ${max} 个字`);
const optionalText = (label: string, max: number) =>
  z
    .string({ error: `${label}要填文字` })
    .trim()
    .max(max, `${label}最多 ${max} 个字`)
    .default("");
const lines = (label: string, max: number) => z.array(text(label, 100)).max(max).default([]);

export const slugSchema = z
  .string({ error: "请填写网址标识" })
  .max(80, "网址标识最多 80 个字符")
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "网址标识只能用小写字母、数字和连字符，例如 civic-cultural-hall");

const isDate = (value: string) => !Number.isNaN(Date.parse(value));
const date = (label: string) =>
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label}要写成 2027-01-31`).refine(isDate, `${label}不是有效日期`);

const assetFields = {
  type: z.enum(keysOf(deliverableTypes), {
    error: `type 只能是 ${Object.keys(deliverableTypes).join("、")}`,
  }),
  placement: z
    .enum(keysOf(assetPlacements), {
      error: `placement 只能是 ${Object.keys(assetPlacements).join("、")}`,
    })
    .optional(),
  drawingNumber: optionalText("图号", 30),
  title: optionalText("图名", 100),
  caption: optionalText("说明", 300),
  alt: text("替代文字", 200),
  source: text("素材来源", 200),
  license: text("授权情况", 300),
  aiGenerated: z.boolean({ error: "aiGenerated 要填 true 或 false，如实说明是否为 AI 生成" }),
  reviewed: z.boolean({ error: "reviewed 要填 true 或 false" }).default(false),
};
type AssetFields = z.output<z.ZodObject<typeof assetFields>>;

const withAssetRules = <Output extends AssetFields, Input>(schema: z.ZodType<Output, Input>) =>
  schema
    .refine(({ placement, type }) => !placement || type === "rendering", {
      path: ["placement"],
      message: "只有效果图能设 placement",
    })
    // 主效果图会出现在首页、列表和分享图上，那里放不下 AI 生成标识（handoff 9.7）
    .refine(({ placement, aiGenerated }) => !placement || !aiGenerated, {
      path: ["aiGenerated"],
      message: "AI 生成的图片只能放在成果图集，不能用作主效果图、白天图或首屏大图",
    });
const asset = withAssetRules(z.strictObject({ file: text("文件", 300), ...assetFields }));

const scoreValue = (label: string) =>
  z.int({ error: `${label}要填整数分` }).min(workScoreRange.min).max(workScoreRange.max, `${label}最高 ${workScoreRange.max} 分`);
const score = z.strictObject({
  ...(Object.fromEntries(
    Object.entries(workScoreItems).map(([key, label]) => [key, scoreValue(label)]),
  ) as Record<keyof typeof workScoreItems, ReturnType<typeof scoreValue>>),
  comment: optionalText("评分意见", 2000),
});
export type WorkScore = z.output<typeof score>;

const authorizationFields = {
  licensor: text("授权方", 100),
  scope: text("授权范围", 500),
  validFrom: date("授权开始日期"),
  /** 不填表示长期有效 */
  validUntil: date("授权结束日期").optional(),
};
const withPeriodRule = <Output extends { validFrom: string; validUntil?: string }, Input>(
  schema: z.ZodType<Output, Input>,
) =>
  schema.refine(({ validFrom, validUntil }) => !validUntil || validUntil >= validFrom, {
    path: ["validUntil"],
    message: "授权结束日期不能早于开始日期",
  });
const authorization = withPeriodRule(
  z.strictObject({ ...authorizationFields, file: text("授权文件", 300).optional() }),
);

/** 作品本身的资料，后台“作品资料”表单填的就是这些。 */
const infoFields = {
  slug: slugSchema,
  title: text("作品名称", 80),
  type: z.enum(keysOf(workTypes), { error: "type 只能是 real_project（真实项目）或 design_work（设计作品）" }),
  buildingType: z.enum(keysOf(buildingTypes), {
    error: `buildingType 只能是 ${Object.keys(buildingTypes).join("、")}`,
  }),
  summary: text("设计要点（一句话）", 200),
  /** 讲清“业主关心什么、怎么解决”，300 字以内（handoff 9.8） */
  body: text("设计说明", 300),
  designPoints: lines("设计要点", 8),
  scale: optionalText("规模", 200),
  facadeMaterials: optionalText("主要材质", 200),
  designScope: optionalText("设计范围", 200),
  colorTemperature: optionalText("色温", 100),
  scenes: lines("场景模式", 8),
  location: text("地点", 100).optional(),
  year: z.int({ error: "年份要填四位数字" }).min(2000).max(2100).optional(),
  clientName: text("客户名称", 100).optional(),
  featured: z.boolean().default(false),
  sortOrder: z.int({ error: "排序要填整数" }).min(0).max(10_000).default(0),
  deliverables: z
    .array(
      z.strictObject({
        name: text("图纸名称", 100),
        count: z.int({ error: "每行写成“名称 数量 单位”，例如：立面灯位图 4 张" }).min(1).max(1000),
        unit: text("单位", 10).default("张"),
      }),
    )
    .max(60)
    .default([]),
};
const manifest = z.strictObject({
  ...infoFields,
  previousSlugs: z.array(slugSchema).max(20).default([]),
  publish: z.boolean().default(false),
  brochure: text("方案册", 300).optional(),
  assets: z.array(asset).max(120),
  score: score.optional(),
  authorizations: z.array(authorization).max(10).default([]),
});
export type WorkManifest = z.output<typeof manifest>;

/** 只有真实项目才能填写的内容（handoff 9.1），数据库另有约束。 */
const realProjectOnly = { location: "地点", year: "年份", clientName: "客户名称" } as const;

type Info = z.output<z.ZodObject<typeof infoFields>>;
type Reject = (path: PropertyKey[], message: string) => void;

/** 官网能看到的文字不能用的词，没有问题时返回 null。 */
function wordingProblem(type: keyof typeof workTypes, value: string): string | null {
  const absolute = absoluteTerms.exec(value)?.[0];
  if (absolute) return `不能使用绝对化用语“${absolute}”`;
  const delivered = type === "design_work" && deliveredTerms.exec(value)?.[0];
  return delivered ? `设计作品不能写“${delivered}”，它没有真实客户，写上就是虚构业绩` : null;
}

function checkInfo(work: Info, reject: Reject): void {
  const visible: [PropertyKey[], string][] = [
    [["title"], work.title],
    [["summary"], work.summary],
    [["body"], work.body],
    [["scale"], work.scale],
    [["designScope"], work.designScope],
    ...work.designPoints.map((value, i): [PropertyKey[], string] => [["designPoints", i], value]),
    ...work.scenes.map((value, i): [PropertyKey[], string] => [["scenes", i], value]),
    ...work.deliverables.map(({ name }, i): [PropertyKey[], string] => [["deliverables", i], name]),
  ];
  for (const [path, value] of visible) {
    const problem = wordingProblem(work.type, value);
    if (problem) reject(path, problem);
  }
  for (const key of ["title", "summary"] as const) {
    const sample = sampleTerms.exec(work[key])?.[0];
    if (sample) reject([key], `会显示在首页和卡片上，不能出现“${sample}”`);
  }
  if (work.type === "design_work") {
    for (const [key, label] of Object.entries(realProjectOnly)) {
      if (work[key as keyof typeof realProjectOnly] !== undefined) {
        reject([key], `设计作品不能填写${label}`);
      }
    }
  }
}

type AssetText = Pick<z.output<typeof asset>, "title" | "caption" | "alt" | "placement">;

/** 素材之间和文字上的问题，index 从 0 开始，与某一张无关时为 null。 */
export function assetProblems(
  type: keyof typeof workTypes,
  assets: readonly AssetText[],
): { index: number | null; message: string }[] {
  const problems: { index: number | null; message: string }[] = [];
  assets.forEach(({ title, caption, alt }, index) => {
    const message = wordingProblem(type, [title, caption, alt].join("\n"));
    if (message) problems.push({ index, message });
  });
  for (const [placement, label] of Object.entries(assetPlacements)) {
    if (assets.filter((item) => item.placement === placement).length > 1) {
      problems.push({ index: null, message: `“${label}”只能指定一张` });
    }
  }
  return problems;
}

export const workManifestSchema = manifest.superRefine((work, ctx) => {
  const reject: Reject = (path, message) => ctx.addIssue({ code: "custom", path, message });
  checkInfo(work, reject);
  for (const { index, message } of assetProblems(work.type, work.assets)) {
    reject(index === null ? ["assets"] : ["assets", index], message);
  }
  if (work.type === "design_work" && work.authorizations.length > 0) {
    reject(["authorizations"], "设计作品没有授权方，不需要授权记录");
  }
  if (work.previousSlugs.includes(work.slug)) reject(["previousSlugs"], "不能包含现在的网址标识");
});

/** 后台分节保存，每节都带打开页面时的版本号，后保存的人会收到冲突提示。 */
const versioned = { workId: z.uuid(), version: z.int().positive() };

const infoSchema = z
  .strictObject({
    ...infoFields,
    /** 新增作品时为空 */
    work: z.strictObject(versioned).nullable(),
  })
  .superRefine((info, ctx) =>
    checkInfo(info, (path, message) => ctx.addIssue({ code: "custom", path, message })),
  );

const linesOf = (value: unknown) =>
  typeof value === "string" ? value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : value;
const orMissing = (value: unknown) => (value === "" ? undefined : value);
const numberOf = (value: unknown) => (typeof value === "string" && value ? Number(value) : orMissing(value));
/** “立面灯位图 4 张”拆成名称、数量和单位 */
const deliverableOf = (line: string) => {
  const [, name, amount, unit] = /^(.+?)\s*(\d+)\s*([^\d\s]*)$/.exec(line) ?? [];
  return name ? { name, count: Number(amount), unit: unit || "张" } : { name: line, count: null };
};

/** 表单里多行文字每行一条，数字是文字；先转成与录入命令相同的结构，再用同一套规则核对。 */
export const workInfoSchema = z.preprocess((input) => {
  if (typeof input !== "object" || input === null) return input;
  const form = input as Record<string, unknown>;
  const deliverables = linesOf(form.deliverables);
  return {
    ...form,
    designPoints: linesOf(form.designPoints),
    scenes: linesOf(form.scenes),
    deliverables: Array.isArray(deliverables)
      ? deliverables.map((line) => (typeof line === "string" ? deliverableOf(line) : line))
      : deliverables,
    sortOrder: numberOf(form.sortOrder),
    year: numberOf(form.year),
    location: orMissing(form.location),
    clientName: orMissing(form.clientName),
  };
}, infoSchema);
export type WorkInfoInput = z.output<typeof workInfoSchema>;

export const workAssetsSchema = z.strictObject({
  ...versioned,
  assets: z
    .array(
      withAssetRules(
        z.strictObject({ ...assetFields, fileId: z.uuid() }),
      ),
    )
    .max(120, "一个作品最多 120 个素材"),
  brochureFileId: z.uuid().nullable(),
});
export type WorkAssetsInput = z.output<typeof workAssetsSchema>;

export const workAuthorizationsSchema = z.strictObject({
  ...versioned,
  authorizations: z
    .array(withPeriodRule(z.strictObject({ ...authorizationFields, fileId: z.uuid().nullable() })))
    .max(10, "最多 10 条授权记录"),
});
export type WorkAuthorizationsInput = z.output<typeof workAuthorizationsSchema>;

export const workScoreSchema = z.strictObject({ ...versioned, score });
/** 评分表单：各项平铺，分数是文字；转成上面的结构后核对，错误仍落在各项上。 */
const scoreKeys = Object.keys(workScoreItems);
const parseScore = (input: unknown) => {
  const form = (typeof input === "object" && input ? input : {}) as Record<string, unknown>;
  const { workId, version, comment, ...rest } = form;
  const scores = scoreKeys.map((key) => [key, numberOf(rest[key])]);
  return { workId, version, comment, ...Object.fromEntries(scores) };
};
export const workScoreFormSchema = z
  .preprocess(parseScore, z.strictObject({ ...versioned, ...score.shape }))
  .transform(({ workId, version, ...values }): WorkScoreInput => ({ workId, version, score: values }));
export type WorkScoreInput = z.output<typeof workScoreSchema>;

export const workPublishSchema = z.strictObject({ ...versioned, publish: z.boolean() });
export type WorkPublishInput = z.output<typeof workPublishSchema>;

/** 发布前要核对的事实。数据来自数据库，不看填写的内容。 */
export type PublishFacts = {
  type: keyof typeof workTypes;
  hasCover: boolean;
  /** 没有审核人的素材数 */
  unreviewedAssets: number;
  /** 文件不存在、没有通过校验或已删除的素材数 */
  brokenAssets: number;
  /** 最近一次评分，没有评过为 null */
  score: Record<keyof typeof workScoreItems, number> | null;
  /** 今天有没有在有效期内的授权 */
  isAuthorized: boolean;
};

/** 不能发布的全部原因，为空才可以发布（handoff 9.10、11.2）。 */
export function publishProblems(facts: PublishFacts): string[] {
  const problems: string[] = [];
  if (!facts.hasCover) problems.push("没有主效果图");
  if (facts.unreviewedAssets > 0) problems.push(`有 ${facts.unreviewedAssets} 个素材没有审核`);
  if (facts.brokenAssets > 0) problems.push(`有 ${facts.brokenAssets} 个素材的文件不可用`);
  if (!facts.score) {
    problems.push("还没有评分");
  } else {
    for (const [key, label] of Object.entries(workScoreItems)) {
      const value = facts.score[key as keyof typeof workScoreItems];
      if (value < workScoreRange.passing) {
        problems.push(`“${label}”只有 ${value} 分，低于 ${workScoreRange.passing} 分`);
      }
    }
  }
  if (facts.type === "real_project" && !facts.isAuthorized) {
    problems.push("真实项目没有在有效期内的展示授权");
  }
  return problems;
}
