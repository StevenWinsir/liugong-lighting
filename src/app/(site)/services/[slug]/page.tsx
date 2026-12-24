import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Container } from "@/components/layout/container";
import { routes, serviceHref } from "@/config/routes";
import { getCachedServices } from "../../../_data/content";
import { UNKNOWN_SLUG } from "../../../_data/unknown-slug";
import { CallToAction } from "../../_components/call-to-action";
import { absoluteUrl, JsonLd, studioData } from "../../_components/json-ld";
import { PageHeading } from "../../_components/page-heading";
import { ServiceArticle } from "../../_components/service-article";

/** 正文随首次响应一起给出，方便搜索引擎读取，因此不先显示骨架屏。 */
export const instant = false;

export async function generateStaticParams() {
  const services = await getCachedServices();
  return services.length > 0 ? services.map(({ slug }) => ({ slug })) : [{ slug: UNKNOWN_SLUG }];
}

async function findService(params: PageProps<"/services/[slug]">["params"]) {
  const [{ slug }, services] = await Promise.all([params, getCachedServices()]);
  return { service: services.find((item) => item.slug === slug), services };
}

export async function generateMetadata({
  params,
}: PageProps<"/services/[slug]">): Promise<Metadata> {
  const { service } = await findService(params);
  if (!service) return {};
  return {
    title: service.name,
    description: `${service.summary}您会拿到：${service.receives.join("、")}。`,
    alternates: { canonical: serviceHref(service.slug) },
  };
}

export default async function ServicePage({ params }: PageProps<"/services/[slug]">) {
  const { service, services } = await findService(params);
  if (!service) notFound();
  const { slug, name, summary } = service;
  const others = services.filter((item) => item.slug !== slug);
  return (
    <>
      <JsonLd
        data={{
          "@type": "Service",
          name,
          description: summary,
          url: absoluteUrl(serviceHref(slug)),
          provider: studioData(),
        }}
      />
      <PageHeading
        title={name}
        intro={summary}
        parents={[{ label: "承办业务", href: routes.services }]}
      />
      <Container className="py-10 md:py-14">
        <ServiceArticle service={service} />
        {others.length > 0 ? (
          <nav aria-label="其他业务" className="mt-14">
            <h2 className="text-h3">其他业务</h2>
            <ul className="mt-3 flex flex-wrap gap-x-8">
              {others.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={serviceHref(item.slug)}
                    className="inline-flex min-h-11 items-center text-link underline-offset-4 hover:underline"
                  >
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </Container>
      <CallToAction />
    </>
  );
}
