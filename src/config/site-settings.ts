/**
 * 第三层配置：站点设置的类型定义和默认值。值存数据库，由管理员在后台维护（R6）。
 * 数据库缺少某项或内容不合格时使用默认值，页面不能报错。
 */
import { z } from "zod";
import { defaultAbout, draftPrivacyPolicy, draftTerms } from "./legal-content";
import { featureDefaults } from "./features";

const text = (max: number) => z.string().trim().max(max, `最多 ${max} 个字`);
const required = (max: number) => text(max).min(1, "不能为空");
const wrongDay = { error: "请选择正确的日期" };
const optionalDay = z.union([z.literal(""), z.iso.date(wrongDay)], wrongDay);
const define = <T>(schema: z.ZodType<T>, defaultValue: T) => ({ schema, defaultValue });

export const siteSettingDefinitions = {
  contact: {
    phone: define(text(30), ""),
    wechatQrUrl: define(z.union([z.literal(""), z.url({ protocol: /^https?$/ })]), ""),
    address: define(text(200), ""),
  },
  compliance: {
    icpNumber: define(text(50), ""),
    policeNumber: define(text(50), ""),
  },
  home: {
    headline: define(required(40), "建筑泛光照明设计与施工图深化"),
    subheadline: define(required(120), "从夜景效果图到可以施工的图纸，由一个团队完整交付。"),
  },
  works: {
    /** 作品说明标准文本，由业主定稿（handoff 9.2、A11） */
    statement: define(text(5000), ""),
  },
  about: {
    /** 关于页正文，格式见 components/rich-text */
    introduction: define(required(5000), defaultAbout),
  },
  legal: {
    /** 隐私政策与用户协议由工作室定稿（handoff 16.2、A9） */
    privacyPolicy: define(required(30_000), draftPrivacyPolicy),
    terms: define(required(30_000), draftTerms),
    /** 生效日期，例如 2027-01-01。为空表示还没有定稿，页面会注明是草稿 */
    effectiveDate: define(optionalDay, ""),
  },
  notification: {
    /** 接收新询单站内通知的员工账号，为空时通知全部管理员 */
    recipientEmails: define(z.array(z.email()).max(20), [] as string[]),
  },
  features: {
    inquiryRequiresVerifiedEmail: define(
      z.boolean(),
      featureDefaults.inquiryRequiresVerifiedEmail as boolean,
    ),
  },
};

type Definitions = typeof siteSettingDefinitions;

export type SiteSettings = {
  [G in keyof Definitions]: {
    [K in keyof Definitions[G]]: Definitions[G][K] extends { defaultValue: infer V } ? V : never;
  };
};

/** 把数据库里的行合并到默认值上。返回被忽略的项，由调用方记录日志。 */
export function resolveSiteSettings(
  rows: ReadonlyArray<{ group: string; key: string; value: unknown }>,
): { settings: SiteSettings; ignored: string[] } {
  const stored = new Map(rows.map((row) => [`${row.group}.${row.key}`, row.value]));
  const ignored: string[] = [];

  const settings = Object.fromEntries(
    Object.entries(siteSettingDefinitions).map(([group, entries]) => [
      group,
      Object.fromEntries(
        Object.entries(entries).map(([key, definition]) => {
          const id = `${group}.${key}`;
          if (!stored.has(id)) return [key, definition.defaultValue];
          const parsed = definition.schema.safeParse(stored.get(id));
          if (parsed.success) return [key, parsed.data];
          ignored.push(id);
          return [key, definition.defaultValue];
        }),
      ),
    ]),
  ) as SiteSettings;

  return { settings, ignored };
}
