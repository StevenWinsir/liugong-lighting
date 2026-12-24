import type { Metadata } from "next";
import { Container } from "@/components/layout/container";
import { Accordion } from "@/components/ui/accordion";
import { routes } from "@/config/routes";
import { getCachedFaqs } from "../../_data/content";
import { CallToAction } from "../_components/call-to-action";
import { JsonLd } from "../_components/json-ld";
import { PageHeading } from "../_components/page-heading";
import { ProcessSteps } from "../_components/process-steps";
import { Section } from "../_components/section";

export const metadata: Metadata = {
  title: "合作流程与常见问题",
  description:
    "从提交需求、评估报价、签约启动，到设计确认和交付配合，每一步都写明您需要做什么；收费方式、时间、所需资料和修改次数也在这里说明。",
  alternates: { canonical: routes.process },
};

export default async function ProcessPage() {
  const faqs = await getCachedFaqs();
  return (
    <>
      <PageHeading
        title="合作流程"
        intro="从提交需求到交付分五步。每一步都写明我们做什么、您需要做什么。"
      />
      <section aria-label="五个步骤">
        <Container className="py-10 md:py-14">
          <h2 className="sr-only">五个步骤</h2>
          <ProcessSteps />
        </Container>
      </section>
      {faqs.length > 0 ? (
        <Section
          id="faq"
          title="常见问题"
          intro="没有找到答案的，可以在提交需求时一并写明。"
          alternate
        >
          <JsonLd
            data={{
              "@type": "FAQPage",
              mainEntity: faqs.map(({ title, content }) => ({
                "@type": "Question",
                name: title,
                acceptedAnswer: { "@type": "Answer", text: content },
              })),
            }}
          />
          <Accordion items={faqs} />
        </Section>
      ) : null}
      <CallToAction />
    </>
  );
}
