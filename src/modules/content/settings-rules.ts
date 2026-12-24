import { z } from "zod";
import { siteSettingDefinitions, type SiteSettings } from "@/config/site-settings";
import { absoluteTerms } from "@/config/wording";

/** 站点设置的分组表单（R6-10）。每组单独保存，规则来自 config/site-settings，不另写一份。 */

export type SettingGroup = keyof SiteSettings;
export const settingGroups = Object.keys(siteSettingDefinitions) as [SettingGroup, ...SettingGroup[]];

/** 会直接显示在官网宣传位置的文字，不能用绝对化用语（handoff 8.2） */
const promotional: Partial<Record<SettingGroup, readonly string[]>> = {
  home: ["headline", "subheadline"],
  about: ["introduction"],
};

const revision = z.string().min(1).max(50);

function groupSchema(group: SettingGroup) {
  const definitions = Object.entries(siteSettingDefinitions[group]) as [string, { schema: z.ZodType }][];
  return z
    .object({
      ...Object.fromEntries(definitions.map(([key, { schema }]) => [key, schema])),
      /** 打开页面时这一组的版本 */
      revision,
    } as Record<string, z.ZodType>)
    .superRefine((values, context) => {
      for (const key of promotional[group] ?? []) {
        const term = absoluteTerms.exec(String(values[key]))?.[0];
        if (term) context.addIssue({ code: "custom", path: [key], message: `不能使用绝对化用语“${term}”` });
      }
    });
}

/** 微信二维码由上传的图片得到地址，表单里只有图片编号：keep 不变，remove 去掉。 */
const contact = z.object({
  phone: siteSettingDefinitions.contact.phone.schema,
  address: siteSettingDefinitions.contact.address.schema,
  wechatImage: z.union([z.enum(["keep", "remove"]), z.uuid()]),
  revision,
});

export const settingSchemas = {
  ...(Object.fromEntries(settingGroups.map((group) => [group, groupSchema(group)])) as {
    [Group in Exclude<SettingGroup, "contact">]: ReturnType<typeof groupSchema>;
  }),
  contact,
};
