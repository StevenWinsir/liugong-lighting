import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Container } from "@/components/layout/container";
import { telHref } from "@/components/tel-href";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { buildingTypes, businessDefaults } from "@/config/business";
import { inquiryPreparation } from "@/config/page-content";
import { routes } from "@/config/routes";
import { getCachedSiteSettings } from "../../_data/site-settings";
import { readSearchParams } from "../../_data/search-params";
import { WechatQr } from "../_components/call-to-action";
import { PageHeading } from "../_components/page-heading";

export const instant = false;

export const metadata: Metadata = {
  title: "提交需求",
  description: "告诉我们建筑类型、所在城市和希望的效果，我们会联系您确认范围并报价。",
  robots: { index: false },
};

const querySchema = z.object({
  building: z
    .enum(Object.keys(buildingTypes) as [keyof typeof buildingTypes])
    .optional()
    .catch(undefined),
});

/**
 * R6 上线在线表单之前的过渡页：全站的“提交需求”都指向这里，先给出要准备的资料和联系方式。
 * 从作品页进来会带上建筑类型（handoff 9.8），表单上线后沿用同一个参数。
 */
export default async function InquiryPage({ searchParams }: PageProps<"/inquiry">) {
  const [{ building }, { contact }] = await Promise.all([
    readSearchParams(searchParams).then((params) => querySchema.parse(params)),
    getCachedSiteSettings(),
  ]);
  const hasContact = contact.phone || contact.wechatQrUrl;
  return (
    <>
      <PageHeading
        title="提交需求"
        intro={`说清楚项目情况，我们会在 ${businessDefaults.responseCommitment}，确认范围后给出报价。`}
      />
      <Container className="grid gap-10 pt-8 pb-16 md:pb-24 lg:grid-cols-2">
        <section aria-labelledby="preparation-title">
          <h2 id="preparation-title" className="text-h3">
            可以先准备这些
          </h2>
          {building ? (
            <p className="mt-3">
              建筑类型：<span className="font-medium text-heading">{buildingTypes[building]}</span>
            </p>
          ) : null}
          <ul className="mt-4 grid gap-3">
            {inquiryPreparation.map((item) => (
              <li key={item} className="flex gap-2 text-heading">
                <Check aria-hidden className="mt-1 size-5 shrink-0 text-link" />
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm">不需要全部准备好，有多少说多少。</p>
        </section>
        <section aria-labelledby="contact-title">
          <h2 id="contact-title" className="text-h3">
            联系我们
          </h2>
          <Alert title="在线提交即将开放" className="mt-4">
            {hasContact
              ? "目前请先用下面的方式联系我们。"
              : "目前还不能在线提交，请稍后再来。"}
          </Alert>
          <div className="mt-6 flex flex-wrap items-start gap-6">
            {contact.phone ? (
              <Button asChild size="large">
                <a href={telHref(contact.phone)} className="tabular-nums">
                  电话 {contact.phone}
                </a>
              </Button>
            ) : (
              <Button asChild variant="secondary">
                <Link href={routes.works}>先看看作品</Link>
              </Button>
            )}
            {contact.wechatQrUrl ? <WechatQr url={contact.wechatQrUrl} /> : null}
          </div>
        </section>
      </Container>
    </>
  );
}
