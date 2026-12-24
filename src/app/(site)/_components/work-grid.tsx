import { DayNightCompare } from "@/components/business/day-night-compare";
import { WorkCaption, WorkCard, workCardStyles } from "@/components/business/work-card";
import { cn } from "@/components/cn";
import { buildingTypes } from "@/config/business";
import { workHref } from "@/config/routes";
import type { PublicImage } from "@/modules/file";
import type { WorkCardData } from "@/modules/content";

export const captionOf = ({ slug, title, buildingType, summary, delivered }: WorkCardData) => ({
  href: workHref(slug),
  name: title,
  category: buildingTypes[buildingType],
  summary,
  delivered,
});

/** 三列等宽的作品网格，列表页和首页第二组使用。 */
export function WorkGrid({
  works,
  headingLevel,
  priorityCount = 0,
}: {
  works: readonly WorkCardData[];
  headingLevel?: "h2" | "h3";
  /** 首屏就能看到的张数，优先加载 */
  priorityCount?: number;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
      {works.map((work, index) => (
        <WorkCard
          key={work.slug}
          {...captionOf(work)}
          image={work.image}
          headingLevel={headingLevel}
          priority={index < priorityCount}
          sizes="(min-width: 1280px) 384px, (min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
        />
      ))}
    </div>
  );
}

/** 大屏分 6 格。首套占大位，其余按总数补满，1 到 6 套都不留空位。类名写全，Tailwind 才能识别。 */
const layouts: Record<number, { lead: string; rest: string; wideRest?: boolean }> = {
  1: { lead: "lg:col-span-6", rest: "" },
  2: { lead: "lg:col-span-4", rest: "lg:col-span-2" },
  3: { lead: "lg:col-span-4 lg:row-span-2", rest: "lg:col-span-2" },
  4: { lead: "lg:col-span-6", rest: "lg:col-span-2" },
  5: {
    lead: "lg:col-span-4 lg:row-span-2",
    rest: "lg:col-span-2 lg:nth-[n+4]:col-span-3",
    wideRest: true,
  },
  6: { lead: "lg:col-span-4 lg:row-span-2", rest: "lg:col-span-2" },
};

/** 首页主作品组：首套最大，有同机位白天图时用日夜对比滑块。 */
export function FeaturedWorks({
  works,
  leadDay,
}: {
  works: readonly WorkCardData[];
  leadDay: PublicImage | null;
}) {
  const [lead, ...rest] = works;
  if (!lead) return null;
  const layout = layouts[Math.min(works.length, 6)]!;
  const wide = layout.lead === "lg:col-span-6";
  const leadSizes = wide
    ? "(min-width: 1280px) 1200px, 100vw"
    : "(min-width: 1280px) 792px, (min-width: 1024px) 66vw, 100vw";
  const leadFrame = cn("aspect-3/2", wide ? "lg:aspect-21/9" : "lg:aspect-auto lg:grow");
  const leadStyles = cn("md:max-lg:col-span-2", layout.lead);
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-6 lg:gap-6">
      {leadDay ? (
        <article className={cn(workCardStyles, leadStyles)}>
          {/* 滑块要盖在整卡链接之上，否则拖动会变成点击链接 */}
          <DayNightCompare
            day={leadDay}
            night={lead.image}
            alt={lead.title}
            sizes={leadSizes}
            className={cn("z-10 rounded-b-none", leadFrame)}
          />
          <WorkCaption {...captionOf(lead)} />
        </article>
      ) : (
        <WorkCard
          {...captionOf(lead)}
          image={lead.image}
          sizes={leadSizes}
          className={leadStyles}
          imageClassName={leadFrame}
        />
      )}
      {rest.map((work) => (
        <WorkCard
          key={work.slug}
          {...captionOf(work)}
          image={work.image}
          sizes={`(min-width: 1280px) ${layout.wideRest ? 588 : 384}px, (min-width: 1024px) ${layout.wideRest ? 50 : 33}vw, (min-width: 768px) 50vw, 100vw`}
          className={cn(
            layout.rest,
            rest.length % 2 === 1 && "md:max-lg:last:col-span-2",
          )}
        />
      ))}
    </div>
  );
}
