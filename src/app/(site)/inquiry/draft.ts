import { inquiryLimits } from "@/config/limits";
import type { InquiryFormInput } from "@/modules/inquiry/client";

/**
 * 需求表单的草稿，只存在客户自己的浏览器里，提交成功后清除（R6-02）。
 * 内容含联系方式，放得太久的不再使用。
 */
const KEY = "liugong.inquiry-draft";
const MAX_AGE_MS = inquiryLimits.draftDays * 86_400_000;

export type FormValues = Omit<Required<InquiryFormInput>, "consent" | "buildingType"> & {
  buildingType: InquiryFormInput["buildingType"] | "";
  consent: boolean;
};
export type Draft = {
  values: FormValues;
  step: number;
  /** 重试时不变，服务端据此识别重复提交 */
  submissionKey: string;
  savedAt: number;
};

export const blankValues: FormValues = {
  buildingType: "",
  city: "",
  projectName: "",
  height: "",
  area: "",
  services: [],
  budgetRange: "",
  expectedDate: "",
  description: "",
  contactName: "",
  email: "",
  phone: "",
  consent: false,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** 读草稿。浏览器禁用存储、内容损坏或过期时返回 null，只取认识的字段，页面改版后不会出错。 */
export function readDraft(): Draft | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!isRecord(saved) || !isRecord(saved.values)) return null;
    const { values, step, submissionKey, savedAt } = saved;
    if (typeof submissionKey !== "string" || typeof savedAt !== "number") return null;
    if (Date.now() - savedAt > MAX_AGE_MS) {
      clearDraft();
      return null;
    }
    const known = Object.entries(blankValues).map(([name, blank]) => {
      const value = values[name];
      const matches = Array.isArray(blank) ? Array.isArray(value) : typeof value === typeof blank;
      return [name, matches ? value : blank];
    });
    return {
      // 是否同意协议每次都要重新勾选
      values: { ...(Object.fromEntries(known) as FormValues), consent: false },
      step: step === 1 || step === 2 ? step : 0,
      submissionKey,
      savedAt,
    };
  } catch {
    return null;
  }
}

export function saveDraft(draft: Omit<Draft, "savedAt">): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    // 无痕模式或空间已满时不保存，不影响提交
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 同上
  }
}
