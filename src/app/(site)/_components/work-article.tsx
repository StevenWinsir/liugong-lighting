import { DayNightCompare } from "@/components/business/day-night-compare";
import { Container } from "@/components/layout/container";
import { Phrase } from "@/components/phrase";
import { Picture } from "@/components/picture";
import { RichText } from "@/components/rich-text";
import { buildingTypes, deliverableTypes, drawingTypes, workTypes } from "@/config/business";
import { drawingNotice } from "@/config/page-content";
import type { WorkDetail } from "@/modules/content";
import { Section } from "./section";
import { WorkGallery, type GalleryGroup } from "./work-gallery";

/** 作品正文，各区域的顺序和内容见 handoff 9.8。官网详情页和后台的发布前预览共用。 */
export function WorkArticle({ work }: { work: WorkDetail }) {
  const groups = galleryGroups(work);
  return (
    <>
      <Hero {...work} />
      <Facts work={work} />
      {work.coverDay ? (
        <Section
          id="compare"
          title="日夜对比"
          intro="拖动分界线，对比同一机位的白天和夜晚。"
          alternate
        >
          <DayNightCompare
            day={work.coverDay.image}
            night={work.cover.image}
            alt={work.title}
            sizes="(min-width: 1280px) 1200px, 100vw"
            className="aspect-3/2 lg:aspect-2/1"
          />
        </Section>
      ) : null}
      {work.body || work.designPoints.length > 0 ? (
        <Section id="design" title="设计说明">
          <div className="grid gap-10 lg:grid-cols-[3fr_2fr] lg:gap-16">
            {work.body ? <RichText>{work.body}</RichText> : null}
            {work.designPoints.length > 0 ? (
              <div>
                <h3 className="text-h3">技术重点</h3>
                <ul className="mt-4 grid gap-3 text-heading">
                  {work.designPoints.map((point) => (
                    <li key={point} className="border-l-2 border-accent pl-4">
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </Section>
      ) : null}
      <Section
        id="gallery"
        title="成果图集"
        intro="点开图片可以全屏查看，双指或滚轮放大，看清灯具编号和尺寸。"
        alternate
      >
        <WorkGallery groups={groups} />
      </Section>
      {work.deliverableList.length > 0 ? (
        <Section id="deliverables" title="成果清单" intro="这套作品包含的全部图纸和文件。">
          <ul className="grid gap-x-12 sm:grid-cols-2">
            {work.deliverableList.map(({ name, count, unit }) => (
              <li
                key={name}
                className="flex items-baseline justify-between gap-4 border-b border-border py-3"
              >
                <span className="text-heading">{name}</span>
                <span className="shrink-0 tabular-nums">
                  {count} {unit}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}

function Hero({ cover, title, summary }: WorkDetail) {
  return (
    <section className="surface-inverse relative isolate overflow-hidden">
      <Picture
        image={cover.image}
        alt={cover.alt}
        priority
        sizes="100vw"
        className="aspect-3/2 w-full object-cover md:aspect-auto md:h-[min(46rem,calc(100svh-8rem))]"
      />
      <div
        aria-hidden
        className="absolute inset-0 hidden bg-linear-to-t from-inverse/90 to-transparent to-60% md:block"
      />
      <Container className="py-6 md:absolute md:inset-x-0 md:bottom-0 md:py-12">
        <h1 className="text-h1">
          <Phrase>{title}</Phrase>
        </h1>
        <p className="mt-2 max-w-prose text-on-inverse">{summary}</p>
      </Container>
    </section>
  );
}

/** 参数表。作品类型与其他项并列，样式相同，不突出也不隐藏（handoff 9.2）。 */
function Facts({ work }: { work: WorkDetail }) {
  const facts: [string, string | number | null][] = [
    ["建筑类型", buildingTypes[work.buildingType]],
    ["规模", work.scale],
    ["主要材质", work.facadeMaterials],
    ["设计范围", work.designScope],
    ["色温", work.colorTemperature],
    ["场景模式", work.scenes.join("、")],
    ["作品类型", workTypes[work.type]],
    ["地点", work.location],
    ["年份", work.year],
    ["客户", work.clientName],
  ];
  return (
    <section aria-label="作品参数" className="py-10 md:py-14">
      <Container>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-x-8 lg:grid-cols-4">
          {facts.map(([label, value]) =>
            value ? (
              <div key={label} className="border-t border-border pt-3">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="mt-1 text-heading">{value}</dd>
              </div>
            ) : null,
          )}
        </dl>
      </Container>
    </section>
  );
}

/** 按成果类型分组，没有内容的类型不显示。图纸旁注明版权和禁止施工（handoff 9.6）。 */
function galleryGroups({ gallery }: WorkDetail): GalleryGroup[] {
  return (Object.keys(deliverableTypes) as (keyof typeof deliverableTypes)[]).flatMap((type) => {
    const isDrawing = drawingTypes.includes(type);
    const items = gallery
      .filter((asset) => asset.type === type)
      .map(({ id, drawingNumber, title, caption, alt, isAiGenerated, image }) => ({
        id,
        title: [drawingNumber, title].filter(Boolean).join(" ") || deliverableTypes[type],
        note: isDrawing ? drawingNotice : undefined,
        caption,
        alt,
        isDrawing,
        isAiGenerated,
        image,
      }));
    return items.length > 0 ? [{ key: type, label: deliverableTypes[type], items }] : [];
  });
}
