import { Images } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Container } from "@/components/layout/container";
import { Button } from "@/components/ui/button";
import { FilterLinks } from "@/components/ui/filter-links";
import { Pagination } from "@/components/ui/pagination";
import { buildingTypes, deliverableTypes } from "@/config/business";
import { routes } from "@/config/routes";
import { workListSchema, type WorkListQuery } from "@/modules/content";
import { getCachedWorkFacets, getCachedWorks } from "../../_data/content";
import { listHref, readSearchParams } from "../../_data/search-params";
import { CallToAction } from "../_components/call-to-action";
import { PageHeading } from "../_components/page-heading";
import { WorkGrid } from "../_components/work-grid";

/** 筛选条件在网址里，正文随首次响应一起给出，方便搜索引擎读取。 */
export const instant = false;

export const metadata: Metadata = {
  title: "作品",
  description:
    "酒店、文化场馆、办公楼、桥梁、商业综合体和仿古街区的泛光照明作品，包含夜景效果图、灯具布置图、节点大样和照度计算。",
  // 筛选结果都是同一批作品，统一指向列表页，避免重复收录
  alternates: { canonical: routes.works },
};

export default async function WorksPage({ searchParams }: PageProps<"/works">) {
  const query = workListSchema.parse(await readSearchParams(searchParams));
  const [{ items, pageCount }, facets] = await Promise.all([
    getCachedWorks(query),
    getCachedWorkFacets(),
  ]);
  const hrefFor = (change: Partial<WorkListQuery>) => {
    const { building, deliverable, page } = { ...query, page: 1, ...change };
    return listHref(routes.works, { building, deliverable, page: page > 1 ? page : undefined });
  };
  const filtered = Boolean(query.building || query.deliverable);
  return (
    <>
      <PageHeading title="作品" intro="每套作品都包含效果图和图纸。图纸可以放大，看清灯具编号和尺寸。" />
      <Container className="py-8 md:py-10">
        {facets.buildings.length > 0 ? (
          <div className="grid gap-4">
            <Filter
              label="建筑类型"
              names={buildingTypes}
              options={facets.buildings}
              current={query.building}
              hrefFor={(building) => hrefFor({ building })}
            />
            <Filter
              label="成果类型"
              names={deliverableTypes}
              options={facets.deliverables}
              current={query.deliverable}
              hrefFor={(deliverable) => hrefFor({ deliverable })}
            />
          </div>
        ) : null}
        <div className="mt-8">
          {items.length > 0 ? (
            <WorkGrid works={items} headingLevel="h2" priorityCount={1} />
          ) : filtered || query.page > 1 ? (
            <EmptyState
              icon={Images}
              title="没有符合条件的作品"
              description="换一个条件试试，或查看全部作品。"
              action={
                <Button asChild variant="secondary">
                  <Link href={routes.works}>查看全部作品</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Images}
              title="作品正在整理"
              description="想先了解我们怎么做，可以看看承办业务，或直接告诉我们您的项目。"
              action={
                <Button asChild variant="secondary">
                  <Link href={routes.services}>看承办业务</Link>
                </Button>
              }
            />
          )}
        </div>
        <div className="mt-8 flex justify-center">
          <Pagination page={query.page} pageCount={pageCount} hrefFor={(page) => hrefFor({ page })} />
        </div>
      </Container>
      <CallToAction />
    </>
  );
}

/** 一组筛选条件。只有一个选项时没有筛选的意义，不显示。 */
function Filter<K extends string>({
  label,
  names,
  options,
  current,
  hrefFor,
}: {
  label: string;
  names: Record<K, string>;
  options: readonly K[];
  current: K | undefined;
  hrefFor: (value: K | undefined) => string;
}) {
  if (options.length < 2) return null;
  return (
    <div className="grid gap-2 lg:grid-cols-[5rem_1fr] lg:items-center">
      <p aria-hidden className="text-sm text-muted">
        {label}
      </p>
      <FilterLinks
        label={label}
        items={[
          { label: "全部", href: hrefFor(undefined), active: current === undefined },
          ...options.map((option) => ({
            label: names[option],
            href: hrefFor(option),
            active: current === option,
          })),
        ]}
      />
    </div>
  );
}
