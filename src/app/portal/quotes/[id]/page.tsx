import type { Metadata } from "next";
import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { StatusBadge } from "@/components/business/status-badge";
import { Alert } from "@/components/ui/alert";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { portalInquiryHref, portalProjectHref, portalQuoteHref, routes } from "@/config/routes";
import { getMyQuote, type MyQuote } from "@/modules/quote";
import { Panel } from "../../../_components/panel";
import { QuoteContent } from "../../../_components/quote-content";
import { QuoteChanges, QuotePdfLinks, QuoteVersions } from "../../../_components/quote-extras";
import { orNotFound, pageId } from "../../../_data/not-found";
import { requireCustomer } from "../../../_data/session";
import { AnswerQuote } from "./answer";

export const metadata: Metadata = { title: "报价详情" };

export default async function MyQuotePage({ params }: PageProps<"/portal/quotes/[id]">) {
  const actor = await requireCustomer();
  const quote = await orNotFound(getMyQuote(actor, await pageId(params)));
  const { id, number, versionNumber, status } = quote;
  return (
    <>
      <Breadcrumb
        items={[
          { label: "报价", href: routes.portalQuotes },
          { label: `${number} 第 ${versionNumber} 版` },
        ]}
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1">{quote.title}</h1>
        <StatusBadge kind="quote" state={status} />
      </div>
      <p className="mt-1 tabular-nums">
        {number} 第 {versionNumber} 版，对应需求{" "}
        <Link
          href={portalInquiryHref(quote.inquiryId)}
          className="text-link underline underline-offset-4"
        >
          {quote.inquiryNumber}
        </Link>
      </p>
      <div className="mt-5 max-w-3xl">
        <Situation quote={quote} />
      </div>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          {quote.previous ? (
            <Panel title={`与第 ${quote.previous.versionNumber} 版的不同`}>
              <QuoteChanges before={quote.previous} after={quote} />
            </Panel>
          ) : null}
          <Panel title="报价内容">
            <QuoteContent quote={quote} />
          </Panel>
          {quote.statementText ? (
            <Panel title="附注：作品说明">
              <p className="whitespace-pre-line">{quote.statementText}</p>
            </Panel>
          ) : null}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Panel title="报价单">
            <QuotePdfLinks fileId={quote.pdfFileId} name={`${number} 第 ${versionNumber} 版`} />
          </Panel>
          {quote.versions.length > 1 ? (
            <Panel title="全部版本">
              <QuoteVersions current={id} versions={quote.versions} hrefFor={portalQuoteHref} />
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}

/** 这份报价现在怎么样、客户要做什么。 */
function Situation({ quote }: { quote: MyQuote }) {
  const { status, answeredAt } = quote;
  const latest = quote.versions[0];
  if (quote.isAnswerable) {
    return (
      <Alert title={`请在 ${quote.validUntil} 前答复`} action={<AnswerQuote {...answerOf(quote)} />}>
        核对明细、付款节点和时间安排。有疑问先联系我们，不要急着接受。
      </Alert>
    );
  }
  if (status === "superseded" && latest) {
    return (
      <Alert
        tone="warning"
        title="这是旧版本，已经不能答复"
        action={
          <Button asChild>
            <Link href={portalQuoteHref(latest.id)}>查看第 {latest.versionNumber} 版</Link>
          </Button>
        }
      >
        我们已经发出新的版本，请以最新的一版为准。
      </Alert>
    );
  }
  if (status === "accepted") {
    return (
      <Alert
        tone="success"
        title={
          quote.answerChannel === "offline" ? "这份报价已由工作室登记为线下确认" : "您已接受这份报价"
        }
        action={
          quote.projectId ? (
            <Button asChild>
              <Link href={portalProjectHref(quote.projectId)}>查看项目</Link>
            </Button>
          ) : null
        }
      >
        {answeredAt ? <DateTime value={answeredAt} /> : null}
      </Alert>
    );
  }
  if (status === "rejected") {
    return (
      <Alert title="这份报价没有被接受">
        <p>我们会根据原因调整。需要继续时请联系我们。</p>
        {quote.answerNote ? (
          <p className="mt-1 whitespace-pre-line text-heading">您写的原因：{quote.answerNote}</p>
        ) : null}
      </Alert>
    );
  }
  return (
    <Alert
      tone="warning"
      title={status === "expired" ? `有效期到 ${quote.validUntil}，已经过期` : "这份报价已经停止使用"}
    >
      需要继续时请联系我们重新报价。
    </Alert>
  );
}

const answerOf = ({
  id,
  version,
  versionNumber,
  total,
  paymentMilestones,
  includedRevisions,
}: MyQuote) => ({
  quoteId: id,
  version,
  versionNumber,
  total,
  paymentMilestones,
  includedRevisions,
});
