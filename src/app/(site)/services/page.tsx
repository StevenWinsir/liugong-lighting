import { ArrowRight, Lamp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Container } from "@/components/layout/container";
import { routes, serviceHref } from "@/config/routes";
import { getCachedServices } from "../../_data/content";
import { CallToAction } from "../_components/call-to-action";
import { PageHeading } from "../_components/page-heading";

export const metadata: Metadata = {
  title: "承办业务",
  description:
    "灯光方案与效果图、三维建模、施工图深化、照度计算与现场调试。每项写清适用情况、交付内容、所需资料和周期，可以单独委托。",
  alternates: { canonical: routes.services },
};

export default async function ServicesPage() {
  const services = await getCachedServices();
  return (
    <>
      <PageHeading
        title="承办业务"
        intro="可以只委托其中一项，也可以从方案做到现场调试。每项都写明您会拿到什么、需要准备什么。"
      />
      <Container className="py-10 md:py-14">
        {services.length === 0 ? (
          <EmptyState
            icon={Lamp}
            title="服务说明正在更新"
            description="您可以先告诉我们项目情况，我们会说明能提供哪些服务。"
          />
        ) : (
          <ul className="border-t border-border">
            {services.map(({ slug, name, summary, receives }) => (
              <li
                key={slug}
                className="group relative grid gap-x-12 gap-y-4 border-b border-border py-8 lg:grid-cols-[2fr_3fr]"
              >
                <div>
                  <h2 className="text-h2">
                    <Link
                      href={serviceHref(slug)}
                      className="underline-offset-4 after:absolute after:inset-0 hover:underline"
                    >
                      {name}
                    </Link>
                  </h2>
                  <p className="mt-2">{summary}</p>
                  <p aria-hidden className="mt-4 inline-flex items-center gap-2 font-medium text-link">
                    查看详情
                    <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" />
                  </p>
                </div>
                {receives.length > 0 ? (
                  <div>
                    <p className="text-sm text-muted">您会拿到</p>
                    <ul className="mt-2 grid gap-x-6 gap-y-2 text-heading sm:grid-cols-2">
                      {receives.map((item) => (
                        <li key={item} className="border-l-2 border-accent pl-3">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Container>
      <CallToAction />
    </>
  );
}
