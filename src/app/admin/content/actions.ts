"use server";

import { refresh, updateTag } from "next/cache";
import { cacheTags } from "@/config/cache";
import {
  addWorkScore,
  deleteFaq,
  faqDeleteSchema,
  faqSchema,
  saveFaq,
  saveService,
  saveWorkAssets,
  saveWorkAuthorizations,
  saveWorkInfo,
  serviceSchema,
  setWorkPublished,
  workAssetsSchema,
  workAuthorizationsSchema,
  workInfoSchema,
  workPublishSchema,
  workScoreFormSchema,
  type WorkChange,
} from "@/modules/content";
import { runAction } from "../../_data/action";
import { requireStaff } from "../../_data/session";

// 权限由业务函数检查，见 src/modules/content。

/** 保存后立即让官网对应的缓存失效，业主回到官网就能看到（handoff 4.6、R6-T9）。 */
function applyChange({ workId, tags, takenDown }: WorkChange) {
  tags.forEach((tag) => updateTag(tag));
  refresh();
  return { workId, takenDown };
}

export async function saveWorkInfoAction(input: unknown) {
  return runAction(workInfoSchema, input, async (info, { ip }) =>
    applyChange(await saveWorkInfo(await requireStaff(), info, ip)),
  );
}

export async function saveWorkAssetsAction(input: unknown) {
  return runAction(workAssetsSchema, input, async (assets, { ip }) =>
    applyChange(await saveWorkAssets(await requireStaff(), assets, ip)),
  );
}

export async function saveWorkAuthorizationsAction(input: unknown) {
  return runAction(workAuthorizationsSchema, input, async (authorizations, { ip }) =>
    applyChange(await saveWorkAuthorizations(await requireStaff(), authorizations, ip)),
  );
}

export async function addWorkScoreAction(input: unknown) {
  return runAction(workScoreFormSchema, input, async (score, { ip }) =>
    applyChange(await addWorkScore(await requireStaff(), score, ip)),
  );
}

export async function setWorkPublishedAction(input: unknown) {
  return runAction(workPublishSchema, input, async (target, { ip }) =>
    applyChange(await setWorkPublished(await requireStaff(), target, ip)),
  );
}

export async function saveServiceAction(input: unknown) {
  return runAction(serviceSchema, input, async (service, { ip }) => {
    await saveService(await requireStaff(), service, ip);
    updateTag(cacheTags.services);
    refresh();
    return null;
  });
}

export async function saveFaqAction(input: unknown) {
  return runAction(faqSchema, input, async (faq, { ip }) => {
    await saveFaq(await requireStaff(), faq, ip);
    updateTag(cacheTags.faqs);
    refresh();
    return null;
  });
}

export async function deleteFaqAction(input: unknown) {
  return runAction(faqDeleteSchema, input, async ({ faqId }, { ip }) => {
    await deleteFaq(await requireStaff(), faqId, ip);
    updateTag(cacheTags.faqs);
    refresh();
    return null;
  });
}
