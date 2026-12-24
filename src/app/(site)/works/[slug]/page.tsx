import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container } from "@/components/layout/container";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { inquiryHref, routes, workHref } from "@/config/routes";
import { site } from "@/config/site";
import type { WorkDetail } from "@/modules/content";
import { getCachedWork, getCachedWorkSlugs } from "../../../_data/content";
import { UNKNOWN_SLUG } from "../../../_data/unknown-slug";
import { CallToAction } from "../../_components/call-to-action";
import { absoluteUrl, breadcrumbData, JsonLd, studioData } from "../../_components/json-ld";
import { WorkArticle } from "../../_components/work-article";

/** 正文随首次响应一起给出，方便搜索引擎读取，因此不先显示骨架屏。 */
export const instant = false;

export async function generateStaticParams() {
  const works = await getCachedWorkSlugs();
  return works.length > 0 ? works.map(({ slug }) => ({ slug })) : [{ slug: UNKNOWN_SLUG }];
}

/** 分享图用主效果图，不加任何类型标注（R5-05）。 */
const shareImage = ({ cover }: WorkDetail) => {
  const { src, width } = cover.image.webp.at(-1)!;
  const height = Math.round((width * cover.image.height) / cover.image.width);
  return { url: src, width, height, alt: cover.alt };
};

export async function generateMetadata({ params }: PageProps<"/works/[slug]">): Promise<Metadata> {
  const work = await getCachedWork((await params).slug);
  if (!work) return {};
  const title = `${work.title}泛光照明设计`;
  const description = work.summary;
  return {
    title,
    description,
    alternates: { canonical: workHref(work.slug) },
    openGraph: {
      type: "article",
      siteName: site.name,
      locale: "zh_CN",
      title,
      description,
      url: workHref(work.slug),
      images: [shareImage(work)],
    },
  };
}

/** 作品详情。正文与后台的预览共用 WorkArticle。 */
export default async function WorkPage({ params }: PageProps<"/works/[slug]">) {
  const work = await getCachedWork((await params).slug);
  if (!work) notFound();
  const crumbs = [
    { label: "首页", href: routes.home },
    { label: "作品", href: routes.works },
    { label: work.title },
  ];
  return (
    <>
      <JsonLd data={breadcrumbData(crumbs)} />
      <JsonLd
        data={{
          "@type": "CreativeWork",
          name: work.title,
          description: work.summary,
          url: absoluteUrl(workHref(work.slug)),
          image: shareImage(work).url,
          dateModified: work.updatedAt,
          creator: studioData(),
        }}
      />
      <Container className="py-2">
        <Breadcrumb items={crumbs} />
      </Container>
      <WorkArticle work={work} />
      <CallToAction
        title="按这个标准为我的项目报价"
        label="提交需求"
        href={inquiryHref(work.buildingType)}
      />
    </>
  );
}
