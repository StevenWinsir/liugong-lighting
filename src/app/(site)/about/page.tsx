import type { Metadata } from "next";
import { Container } from "@/components/layout/container";
import { RichText } from "@/components/rich-text";
import { telHref } from "@/components/tel-href";
import { routes } from "@/config/routes";
import { site } from "@/config/site";
import { getCachedSiteSettings } from "../../_data/site-settings";
import { CallToAction } from "../_components/call-to-action";
import { JsonLd, studioData } from "../_components/json-ld";
import { PageHeading } from "../_components/page-heading";

export const metadata: Metadata = {
  title: "关于工作室",
  description: `${site.name}专做建筑泛光照明的设计和图纸：从效果图、三维建模到施工图、照明计算和现场调试。`,
  alternates: { canonical: routes.about },
};

export default async function AboutPage() {
  const { about, contact } = await getCachedSiteSettings();
  const hasContact = contact.phone || contact.address;
  return (
    <>
      <JsonLd data={studioData(contact)} />
      <PageHeading title="关于工作室" />
      <Container className="grid gap-12 py-10 md:py-14 lg:grid-cols-[1fr_20rem]">
        <RichText>{about.introduction}</RichText>
        {hasContact ? (
          <aside aria-label="联系方式" className="h-fit rounded-card border border-border p-6">
            <h2 className="text-h3">联系我们</h2>
            <dl className="mt-4 grid gap-4">
              {contact.phone ? (
                <div>
                  <dt className="text-sm text-muted">电话</dt>
                  <dd>
                    <a
                      href={telHref(contact.phone)}
                      className="inline-flex min-h-11 items-center text-link tabular-nums underline-offset-4 hover:underline"
                    >
                      {contact.phone}
                    </a>
                  </dd>
                </div>
              ) : null}
              {contact.address ? (
                <div>
                  <dt className="text-sm text-muted">地址</dt>
                  <dd className="mt-1 text-heading">{contact.address}</dd>
                </div>
              ) : null}
            </dl>
          </aside>
        ) : null}
      </Container>
      <CallToAction />
    </>
  );
}
