import { ArrowRight, Box, Calculator, Lightbulb, Ruler, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { DayNightCompare } from "@/components/business/day-night-compare";
import { DeliverablePanel } from "@/components/business/deliverable-panel";
import { WorkCaption, WorkCard } from "@/components/business/work-card";
import { Container } from "@/components/layout/container";
import { Phrase } from "@/components/phrase";
import { telHref } from "@/components/tel-href";
import { Accordion } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { businessDefaults, type serviceTypes } from "@/config/business";
import { defaultFaqs, defaultServices } from "@/config/default-content";
import { routes } from "@/config/routes";
import type { SiteSettings } from "@/config/site-settings";
import { getCachedSiteSettings } from "../_data/site-settings";
import {
  deliverables,
  featuredWork,
  heroImage,
  processSteps,
  serviceHref,
  workHref,
  works,
} from "./_home/content";
import { Section } from "./_home/section";

/** 首页 8 个区块，顺序和要点见 handoff 8.2；页头、页脚在布局中。 */
export default async function HomePage() {
  const { home, contact } = await getCachedSiteSettings();
  return (
    <>
      <Hero {...home} />
      <Services />
      <Deliverables />
      <Works />
      <Process />
      <Faqs />
      <CallToAction contact={contact} />
    </>
  );
}

function Hero({ headline, subheadline }: SiteSettings["home"]) {
  return (
    <section className="surface-inverse relative isolate overflow-hidden">
      {/* 手机上图片按高度铺满会被放大，sizes 按实际铺开的宽度给出 */}
      <Image
        src={heroImage}
        alt=""
        fill
        preload
        fetchPriority="high"
        sizes="(min-width: 1024px) 100vw, 1100px"
        className="-z-20 object-cover object-[72%_50%] lg:object-center"
      />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-linear-to-t from-inverse from-25% via-inverse/70 via-45% to-inverse/0 lg:bg-linear-to-r lg:from-inverse/95 lg:from-10% lg:via-inverse/70 lg:via-45% lg:to-transparent lg:to-75%"
      />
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

const serviceIcons: Record<keyof typeof serviceTypes, LucideIcon> = {
  concept_rendering: Lightbulb,
  modeling: Box,
  construction_drawing: Ruler,
  calculation_commissioning: Calculator,
};

function Services() {
  return (
    <Section id="services" title="承办业务" intro="可以只委托其中一项，也可以从方案做到现场调试。">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
        {Object.entries(defaultServices).map(([key, service]) => {
          const Icon = serviceIcons[key as keyof typeof defaultServices];
          return (
            <li
              key={key}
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
              <div className="mt-auto border-t border-border pt-4">
                <p className="text-sm text-muted">您会拿到</p>
                <ul className="mt-2 grid gap-1 text-sm text-heading lg:min-h-26 lg:content-start">
                  {service.receives.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Deliverables() {
  const entries = Object.entries(deliverables);
  return (
    <Section
      id="deliverables"
      title="交付成果"
      intro="成果分六类，按项目需要组合。先看看图纸长什么样。"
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
        {entries.map(([key, item]) => (
          <TabsContent key={key} value={key}>
            <DeliverablePanel {...item} />
          </TabsContent>
        ))}
      </Tabs>
    </Section>
  );
}

function Works() {
  return (
    <Section id="works" title="作品展示" intro="拖动分界线，对比同一栋建筑的白天和夜晚。">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
        <article className="relative flex flex-col overflow-hidden rounded-card border border-border bg-background transition-colors hover:border-control md:col-span-2 lg:row-span-2">
          {/* 滑块要盖在整卡链接之上，否则拖动会变成点击链接 */}
          <DayNightCompare
            day={featuredWork.dayImage}
            night={featuredWork.image}
            alt={featuredWork.name}
            sizes="(min-width: 1280px) 792px, (min-width: 1024px) 66vw, 100vw"
            className="z-10 aspect-3/2 rounded-b-none lg:aspect-auto lg:grow"
          />
          <WorkCaption {...featuredWork} href={workHref(featuredWork.slug)} />
        </article>
        {works.map((work) => (
          <WorkCard
            key={work.slug}
            {...work}
            href={workHref(work.slug)}
            sizes="(min-width: 1280px) 384px, (min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
            className="md:max-lg:last:col-span-2"
          />
        ))}
      </div>
      <Link
        href={routes.works}
        className="mt-8 inline-flex min-h-11 items-center gap-2 font-medium text-link underline-offset-4 hover:underline"
      >
        查看全部作品
        <ArrowRight aria-hidden className="size-5" />
      </Link>
    </Section>
  );
}

function Process() {
  return (
    <Section
      id="process"
      title="合作流程"
      intro="从提交需求到交付分五步，每一步都写明您需要做什么。"
      alternate
    >
      <ol className="grid gap-x-6 gap-y-8 lg:grid-cols-5">
        {processSteps.map((step, index) => (
          <li key={step.title} className="border-t-2 border-heading pt-4">
            <h3 className="flex items-baseline gap-2 text-h3">
              <span aria-hidden className="text-link tabular-nums">
                {index + 1}
              </span>
              {step.title}
            </h3>
            <p className="mt-2 text-sm">{step.studio}</p>
            <p className="mt-3 text-sm text-heading">
              <span className="block text-muted">您要做的</span>
              {step.client}
            </p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Faqs() {
  return (
    <Section id="faq" title="常见问题" intro="没有找到答案的，可以在提交需求时一并写明。">
      <Accordion items={defaultFaqs} />
    </Section>
  );
}

function CallToAction({ contact }: Pick<SiteSettings, "contact">) {
  return (
    <section aria-labelledby="contact-title" className="surface-inverse py-16 md:py-20">
      <Container className="flex flex-col gap-10 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 id="contact-title" className="text-h1">
            <Phrase>说说您的项目</Phrase>
          </h2>
          <p className="mt-3 max-w-prose">
            不需要先准备齐全部资料。提交后，我们会在 {businessDefaults.responseCommitment}。
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild variant="accent" size="large">
              <Link href={routes.inquiry}>提交需求</Link>
            </Button>
            {contact.phone ? (
              <Button asChild variant="inverse" size="large">
                <a href={telHref(contact.phone)} className="tabular-nums">
                  电话 {contact.phone}
                </a>
              </Button>
            ) : null}
          </div>
        </div>
        {contact.wechatQrUrl ? (
          <figure className="w-40 shrink-0">
            <Image
              src={contact.wechatQrUrl}
              alt="微信二维码"
              width={160}
              height={160}
              unoptimized
              className="rounded-control bg-background p-2"
            />
            <figcaption className="mt-2 text-center text-sm">微信扫码咨询</figcaption>
          </figure>
        ) : null}
      </Container>
    </section>
  );
}
