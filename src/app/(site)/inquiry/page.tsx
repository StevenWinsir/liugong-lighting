import { Check } from "lucide-react";
import type { Metadata } from "next";
import { z } from "zod";
import { Container } from "@/components/layout/container";
import { telHref } from "@/components/tel-href";
import { Button } from "@/components/ui/button";
import { buildingTypes, businessDefaults } from "@/config/business";
import { inquiryPreparation } from "@/config/page-content";
import { routes } from "@/config/routes";
import { readSearchParams } from "../../_data/search-params";
import { getCurrentActor } from "../../_data/session";
import { getCachedSiteSettings } from "../../_data/site-settings";
import { WechatQr } from "../_components/call-to-action";
import { PageHeading } from "../_components/page-heading";
import { InquiryForm } from "./inquiry-form";

export const instant = false;

export const metadata: Metadata = {
  title: "提交需求",
  description: "告诉我们建筑类型、所在城市和希望的效果，我们会联系您确认范围并报价。",
  alternates: { canonical: routes.inquiry },
};

const querySchema = z.object({
  building: z
    .enum(Object.keys(buildingTypes) as [keyof typeof buildingTypes])
    .optional()
    .catch(undefined),
});

/** 提交需求（R6-01）。从作品页进来会带上建筑类型（handoff 9.8）。 */
export default async function InquiryPage({ searchParams }: PageProps<"/inquiry">) {
  const [{ building }, { contact }, actor] = await Promise.all([
    readSearchParams(searchParams).then((params) => querySchema.parse(params)),
    getCachedSiteSettings(),
    getCurrentActor(),
  ]);
  return (
    <>
      <PageHeading
        title="提交需求"
        intro={`分三步，大约 3 分钟。我们会在 ${businessDefaults.responseCommitment}，确认范围后给出报价。`}
      />
      <Container className="grid gap-12 pt-8 pb-16 md:pb-24 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-16">
        <div className="relative max-w-2xl">
          {building ? (
            <p className="mb-6">
              已按您看的作品选好建筑类型：
              <span className="font-medium text-heading">{buildingTypes[building]}</span>
              ，可以修改。
            </p>
          ) : null}
          <InquiryForm
            building={building}
            email={actor?.role === "customer" ? actor.email : undefined}
          />
        </div>
        <aside className="grid content-start gap-10">
          <section aria-labelledby="preparation-title">
            <h2 id="preparation-title" className="text-h3">
              可以先准备这些
            </h2>
            <ul className="mt-4 grid gap-3">
              {inquiryPreparation.map((item) => (
                <li key={item} className="flex gap-2 text-heading">
                  <Check aria-hidden className="mt-1 size-5 shrink-0 text-link" />
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm">不需要全部准备好，有多少说多少。图纸和照片在提交后上传。</p>
          </section>
          {contact.phone || contact.wechatQrUrl ? (
            <section aria-labelledby="contact-title">
              <h2 id="contact-title" className="text-h3">
                也可以直接联系我们
              </h2>
              <div className="mt-4 flex flex-wrap items-start gap-6">
                {contact.phone ? (
                  <Button asChild variant="secondary">
                    <a href={telHref(contact.phone)} className="tabular-nums">
                      电话 {contact.phone}
                    </a>
                  </Button>
                ) : null}
                {contact.wechatQrUrl ? <WechatQr url={contact.wechatQrUrl} /> : null}
              </div>
            </section>
          ) : null}
        </aside>
      </Container>
    </>
  );
}
