import { FilterLinks } from "@/components/ui/filter-links";
import { routes } from "@/config/routes";

const sections = [
  { label: "作品", href: routes.adminContent },
  { label: "服务项", href: routes.adminServices },
  { label: "常见问题", href: routes.adminFaqs },
];

/** 内容管理三个列表页共用的切换。 */
export function ContentNav({ current }: { current: string }) {
  return (
    <FilterLinks
      label="内容分类"
      items={sections.map((item) => ({ ...item, active: item.href === current }))}
    />
  );
}
