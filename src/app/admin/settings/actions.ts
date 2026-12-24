"use server";

import { refresh, updateTag } from "next/cache";
import { z } from "zod";
import { cacheTags } from "@/config/cache";
import { saveSettings, settingGroups, settingSchemas } from "@/modules/content";
import { runAction } from "../../_data/action";
import { requireStaff } from "../../_data/session";

const groupSchema = z.enum(settingGroups);

/** 保存一组站点设置，官网立即更新。权限由业务函数检查。 */
export async function saveSettingsAction(group: unknown, input: unknown) {
  const name = groupSchema.parse(group);
  return runAction(settingSchemas[name], input, async (values, { ip }) => {
    await saveSettings(await requireStaff(), name, values, ip);
    updateTag(cacheTags.siteSettings);
    refresh();
    return null;
  });
}
