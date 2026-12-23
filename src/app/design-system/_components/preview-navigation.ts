import { routes } from "@/config/routes";

/** 门户和后台的真实页面在 R3 之后建立，预览里让每个栏目都指向预览页自身。 */
export function toPreview<T extends { href: string }>(items: readonly T[], base: string): T[] {
  return items.map((item, index) => ({
    ...item,
    href: index === 0 ? base : `${base}?section=${index}`,
  }));
}

export const previews = {
  portal: `${routes.designSystem}/portal`,
  admin: `${routes.designSystem}/admin`,
} as const;
