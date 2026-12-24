import { ArrowRight, Box, Calculator, Lamp, Lightbulb, Ruler, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DeliverablePanel } from "@/components/business/deliverable-panel";
import { EmptyState } from "@/components/business/empty-state";
import { Container } from "@/components/layout/container";
import { Phrase } from "@/components/phrase";
import { Picture } from "@/components/picture";
import { Accordion } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { defaultServices } from "@/config/default-content";
import type { deliverableTypes } from "@/config/business";
import { deliverableInfo } from "@/config/page-content";
import { routes, serviceHref } from "@/config/routes";
import type { SiteSettings } from "@/config/site-settings";
import type { getHomeWorks, Service } from "@/modules/content";
import type { PublicImage } from "@/modules/file";
import { getCachedFaqs, getCachedHomeWorks, getCachedServices } from "../_data/content";
import { getCachedSiteSettings } from "../_data/site-settings";
import { CallToAction } from "./_components/call-to-action";
import { JsonLd, studioData } from "./_components/json-ld";
import { ProcessSteps } from "./_components/process-steps";
import { Section } from "./_components/section";
import { FeaturedWorks, WorkGrid } from "./_components/work-grid";

export const metadata: Metadata = { alternates: { canonical: routes.home } };

type HomeWorks = Awaited<ReturnType<typeof getHomeWorks>>;

/** 首页 8 个区块，顺序和要点见 handoff 8.2；页头、页脚在布局中。 */
export default async function HomePage() {
  const [{ home, contact }, works, services, faqs] = await Promise.all([
    getCachedSiteSettings(),
    getCachedHomeWorks(),
    getCachedServices(),
    getCachedFaqs(),
  ]);
  return (
    <>
      <JsonLd data={studioData(contact)} />
      <Hero {...home} image={works.hero} />
      <Services services={services} />
      <Deliverables samples={works.samples} />
      <Works {...works} />
      <Section
        id="process"
        title="合作流程"
        intro="从提交需求到交付分五步，每一步都写明您需要做什么。"
        alternate
      >
        <ProcessSteps />
      </Section>
      {faqs.length > 0 ? (
        <Section id="faq" title="常见问题" intro="没有找到答案的，可以在提交需求时一并写明。">
          <Accordion items={faqs} />
        </Section>
      ) : null}
      <CallToAction />
    </>
  );
}

function Hero({
  headline,
  subheadline,
  image,
}: SiteSettings["home"] & { image: PublicImage | null }) {
  return (
    <section className="surface-inverse relative isolate overflow-hidden">
      {image ? (
        <>
          {/* 手机上图片按高度铺满，左右会被裁掉，sizes 按实际铺开的宽度给出 */}
          <Picture
            image={image}
            alt=""
            priority
            phoneMaxWidth={1600}
            sizes="(min-width: 1024px) 100vw, 1100px"
            className="absolute inset-0 -z-20 size-full object-cover object-[72%_50%] lg:object-center"
          />
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-linear-to-t from-inverse from-25% via-inverse/70 via-45% to-inverse/0 lg:bg-linear-to-r lg:from-inverse/95 lg:from-10% lg:via-inverse/70 lg:via-45% lg:to-transparent lg:to-75%"
          />
        </>
      ) : null}
      <Container className="flex min-h-[min(40rem,calc(100svh-4rem))] flex-col justify-end py-12 lg:min-h-[min(44rem,calc(100svh-4.5rem))] lg:justify-center lg:py-24">
        <h1 className="max-w-[12em] text-display tracking-tight">
          <Phrase>{headline}</Phrase>
        </h1>
        <p className="mt-5 max-w-[30em] text-on-inverse">
          <Phrase>{subheadline}</Phrase>
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild variant="accent" size="large">
            <Link href={routes.inquiry}>提交需求</Link>
          </Button>
          <Button asChild variant="inverse" size="large">
            <a href="#works">看作品</a>
          </Button>
        </div>
      </Container>
    </section>
  );
}

/** 四项承办业务各有图标，后台新增的服务用通用图标。 */
const serviceIcons: Record<string, LucideIcon> = {
  [defaultServices.concept_rendering.slug]: Lightbulb,
  [defaultServices.modeling.slug]: Box,
  [defaultServices.construction_drawing.slug]: Ruler,
  [defaultServices.calculation_commissioning.slug]: Calculator,
};

function Services({ services }: { services: readonly Service[] }) {
  if (services.length === 0) return null;
  return (
    <Section id="services" title="承办业务" intro="可以只委托其中一项，也可以从方案做到现场调试。">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
        {services.map((service) => {
          const Icon = serviceIcons[service.slug] ?? Lamp;
          return (
            <li
              key={service.slug}
              className="group relative flex flex-col rounded-card border border-border bg-background p-6 transition-colors hover:border-control"
            >
              <Icon aria-hidden className="size-7 text-link" strokeWidth={1.5} />
              <h3 className="mt-5 text-h3">
                <Link
                  href={serviceHref(service.slug)}
                  className="underline-offset-4 after:absolute after:inset-0 after:rounded-card hover:underline"
                >
                  <Phrase>{service.name}</Phrase>
                </Link>
              </h3>
              <p className="mt-2 mb-5 text-sm">{service.summary}</p>
              {service.receives.length > 0 ? (
                <div className="mt-auto border-t border-border pt-4">
                  <p className="text-sm text-muted">您会拿到</p>
                  <ul className="mt-2 grid gap-1 text-sm text-heading lg:min-h-26 lg:content-start">
                    {service.receives.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Deliverables({ samples }: Pick<HomeWorks, "samples">) {
  const entries = Object.entries(deliverableInfo) as [
    keyof typeof deliverableTypes,
    (typeof deliverableInfo)["rendering"],
  ][];
  const intro = "成果分六类，按项目需要组合。";
  return (
    <Section
      id="deliverables"
      title="交付成果"
      intro={samples.length > 0 ? `${intro}先看看图纸长什么样。` : intro}
      alternate
    >
      <Tabs defaultValue={entries[0]![0]}>
        <TabsList aria-label="成果类型">
          {entries.map(([key, item]) => (
            <TabsTrigger key={key} value={key}>
              {item.name}
            </TabsTrigger>
          ))}
        </TabsList>
        {entries.map(([key, item]) => {
          const sample = samples.find(({ type }) => type === key);
          return (
            <TabsContent key={key} value={key}>
              <DeliverablePanel {...item} image={sample && { ...sample.image, alt: sample.alt }} />
            </TabsContent>
          );
        })}
      </Tabs>
    </Section>
  );
}

/** 真实项目达到三个时分成两组，标题随之变化（handoff 9.3）。 */
function Works({ split, main, more, leadDay }: HomeWorks) {
  if (main.length === 0) {
    return (
      <Section id="works" title="作品展示">
        <EmptyState
          icon={Lamp}
          title="作品正在整理"
          description="想先了解我们怎么做，可以看看承办业务，或直接告诉我们您的项目。"
          action={
            <Button asChild variant="secondary">
              <Link href={routes.services}>看承办业务</Link>
            </Button>
          }
        />
      </Section>
    );
  }
  const allWorks = (
    <Link
      href={routes.works}
      className="mt-8 inline-flex min-h-11 items-center gap-2 font-medium text-link underline-offset-4 hover:underline"
    >
      查看全部作品
      <ArrowRight aria-hidden className="size-5" />
    </Link>
  );
  return (
    <>
      <Section
        id="works"
        title={split ? "已交付项目" : "作品展示"}
        intro={
          leadDay
            ? "拖动分界线，对比同一栋建筑的白天和夜晚。"
            : "点开作品，查看效果图、图纸和计算结果。"
        }
        className={more.length > 0 ? "pb-0 md:pb-0" : undefined}
      >
        <FeaturedWorks works={main} leadDay={leadDay} />
        {more.length > 0 ? null : allWorks}
      </Section>
      {more.length > 0 ? (
        <Section id="more-works" title="更多作品">
          <WorkGrid works={more} />
          {allWorks}
        </Section>
      ) : null}
    </>
  );
}
