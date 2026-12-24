import { Container } from "@/components/layout/container";
import { RichText } from "@/components/rich-text";
import { Alert } from "@/components/ui/alert";
import { getCachedSiteSettings } from "../../_data/site-settings";
import { PageHeading } from "./page-heading";

/** 隐私政策和用户协议。正文由工作室定稿；没有填写生效日期就注明是草稿，不让人误以为已经生效。 */
export async function LegalPage({
  title,
  document,
}: {
  title: string;
  document: "privacyPolicy" | "terms";
}) {
  const { legal } = await getCachedSiteSettings();
  const { effectiveDate } = legal;
  return (
    <>
      <PageHeading title={title}>
        {effectiveDate ? (
          <p className="mt-3 text-sm text-muted">生效日期：{effectiveDate}</p>
        ) : (
          <Alert tone="warning" title="这是草稿，尚未生效" className="mt-6 max-w-prose">
            正式文本由工作室定稿后公布。
          </Alert>
        )}
      </PageHeading>
      <Container className="pt-8 pb-16 md:pb-24">
        <RichText>{legal[document]}</RichText>
      </Container>
    </>
  );
}
