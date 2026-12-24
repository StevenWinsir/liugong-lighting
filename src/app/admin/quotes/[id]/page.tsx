import type { Metadata } from "next";
import Link from "next/link";
import { DateTime, formatDateTime } from "@/components/business/date-time";
import { DownloadLink } from "@/components/business/download-link";
import { StatusBadge } from "@/components/business/status-badge";
import { Timeline } from "@/components/business/timeline";
import { Alert } from "@/components/ui/alert";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { answerChannels } from "@/config/business";
import {
  adminInquiryHref,
  adminProjectHref,
  adminQuoteEditHref,
  adminQuoteHref,
  fileHref,
  routes,
} from "@/config/routes";
import { quoteWorkflow } from "@/config/workflow";
import { getWorksStatement } from "@/modules/content";
import { can } from "@/modules/identity";
import { getQuote, type QuoteDetail } from "@/modules/quote";
import { FactList } from "../../../_components/inquiry-facts";
import { Panel } from "../../../_components/panel";
import { QuoteContent } from "../../../_components/quote-content";
import { QuoteChanges, QuotePdfLinks, QuoteVersions } from "../../../_components/quote-extras";
import { orNotFound, pageId } from "../../../_data/not-found";
import { requireStaff } from "../../../_data/session";
import { CreateQuote } from "../../_components/create-quote";
import { OfflineAnswer, SendQuote, VoidQuote } from "./quote-actions";

export const metadata: Metadata = { title: "报价详情" };

export default async function QuotePage({ params }: PageProps<"/admin/quotes/[id]">) {
  const actor = await requireStaff("quote.draft");
  const [quote, statement] = await Promise.all([
    pageId(params).then((id) => orNotFound(getQuote(actor, id))),
    getWorksStatement(),
  ]);
  const { id, number, versionNumber, status, version, inquiryStatus } = quote;
  const isAdmin = can(actor, "quote.send");
  const target = { quoteId: id, version };
  const missing = [
    ...quote.missing,
    ...(status === "draft" && !statement ? ["在“设置”里填写作品说明"] : []),
  ];
  const canRevise =
    ["sent", "rejected", "expired"].includes(status) &&
    ["quoted", "evaluating", "awaiting_info"].includes(inquiryStatus);
  const hasDraft = quote.versions.find((item) => item.status === "draft");
  return (
    <>
      <Breadcrumb
        items={[
          { label: "报价", href: routes.adminQuotes },
          { label: `${number} 第 ${versionNumber} 版` },
        ]}
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1 tabular-nums">
          {number} 第 {versionNumber} 版
        </h1>
        <StatusBadge kind="quote" state={status} />
      </div>
      <p className="mt-1">
        询单{" "}
        <Link
          href={adminInquiryHref(quote.inquiryId)}
          className="text-link tabular-nums underline underline-offset-4"
        >
          {quote.inquiryNumber}
        </Link>
        ，由{quote.createdBy ?? "已删除的成员"}于 <DateTime value={quote.createdAt} /> 编制
      </p>

      {missing.length > 0 ? (
        <Alert tone="warning" title="发送前还要" className="mt-5 max-w-3xl">
          <ul className="grid list-disc gap-1 pl-5">
            {missing.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {quote.projectId ? (
        <Alert
          tone="success"
          title={`已建立项目 ${quote.projectNumber}`}
          className="mt-5 max-w-3xl"
          action={
            <Button asChild variant="secondary">
              <Link href={adminProjectHref(quote.projectId)}>查看项目</Link>
            </Button>
          }
        />
      ) : null}
      <div className="mt-5 flex flex-wrap items-start gap-3">
        {status === "draft" ? (
          <>
            {isAdmin && missing.length === 0 ? (
              <SendQuote
                {...target}
                versionNumber={versionNumber}
                total={quote.total}
                validDays={quote.validDays}
                reachable={quote.reachable}
              />
            ) : null}
            <Button asChild variant={missing.length > 0 ? "primary" : "secondary"}>
              <Link href={adminQuoteEditHref(id)}>编辑报价</Link>
            </Button>
            {isAdmin ? <VoidQuote {...target} /> : null}
          </>
        ) : null}
        {canRevise ? (
          <CreateQuote
            inquiryId={quote.inquiryId}
            label={hasDraft ? `打开第 ${hasDraft.versionNumber} 版草稿` : "新建版本"}
          />
        ) : null}
        {quote.isAnswerable && isAdmin ? <OfflineAnswer {...target} /> : null}
      </div>
      {status === "draft" && !isAdmin && missing.length === 0 ? (
        <p className="mt-3">内容已填完整，请管理员检查后发送。</p>
      ) : null}

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Panel title="报价内容">
            <QuoteContent quote={quote} />
          </Panel>
          {quote.previous ? (
            <Panel title={`与第 ${quote.previous.versionNumber} 版的不同`}>
              <QuoteChanges before={quote.previous} after={quote} />
            </Panel>
          ) : null}
          {quote.statementText ? (
            <Panel title="附注：作品说明">
              <p className="text-sm">版本 {quote.statementVersion}</p>
              <p className="mt-2 whitespace-pre-line">{quote.statementText}</p>
            </Panel>
          ) : null}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6">
          {quote.answeredAt ? <AnswerPanel quote={quote} /> : null}
          {status === "draft" || status === "voided" ? null : (
            <Panel title="报价单">
              <QuotePdfLinks fileId={quote.pdfFileId} name={`${number} 第 ${versionNumber} 版`} />
            </Panel>
          )}
          {quote.internalNote ? (
            <Panel title="内部备注">
              <p className="break-words whitespace-pre-line">{quote.internalNote}</p>
            </Panel>
          ) : null}
          <Panel title="全部版本">
            <QuoteVersions current={id} versions={quote.versions} hrefFor={adminQuoteHref} />
          </Panel>
          <Panel title="状态记录">
            <Timeline
              items={quote.history.map((entry) => ({
                id: entry.id,
                title: quoteWorkflow[entry.to].label,
                state: "done",
                time: formatDateTime(entry.createdAt),
                detail: (
                  <>
                    <p>{entry.actor ?? "系统"}</p>
                    {entry.reason ? <p className="whitespace-pre-line">{entry.reason}</p> : null}
                  </>
                ),
              }))}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}

/** 答复记录：谁、什么时间、用什么方式、针对哪一版（handoff 10.3）。 */
function AnswerPanel({ quote }: { quote: QuoteDetail }) {
  const offline = quote.answerChannel === "offline";
  return (
    <Panel title="客户答复">
      <FactList
        facts={[
          ["方式", quote.answerChannel && answerChannels[quote.answerChannel]],
          [offline ? "登记人" : "操作人", quote.answeredBy],
          ["时间", quote.answeredAt ? <DateTime key="at" value={quote.answeredAt} /> : null],
          ["IP", quote.answerIp],
        ]}
      />
      {quote.answerNote ? (
        <dl className="mt-4">
          <dt className="text-sm">{offline ? "确认经过" : "原因"}</dt>
          <dd className="mt-1 break-words whitespace-pre-line text-heading">{quote.answerNote}</dd>
        </dl>
      ) : null}
      {quote.vouchers.length > 0 ? (
        <ul aria-label="凭证" className="mt-4 divide-y divide-border border-t border-border">
          {quote.vouchers.map(({ fileId, name }) => (
            <li key={fileId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 break-all text-heading">{name}</span>
              <DownloadLink href={fileHref.download(fileId)} name={name} />
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}
