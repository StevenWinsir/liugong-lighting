import type { Metadata } from "next";
import Link from "next/link";
import { formatDateTime } from "@/components/business/date-time";
import { StatusBadge } from "@/components/business/status-badge";
import { Timeline } from "@/components/business/timeline";
import { Alert } from "@/components/ui/alert";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { businessDefaults } from "@/config/business";
import { portalQuoteHref, routes } from "@/config/routes";
import { inquiryWorkflow } from "@/config/workflow";
import { getMyInquiry, isOpen, type InquiryStatus } from "@/modules/inquiry";
import { findMyLatestQuote } from "@/modules/quote";
import { AttachmentList } from "../../../_components/attachment-list";
import { AttachmentUploader } from "../../../_components/attachment-uploader";
import { FactList, InquiryFacts } from "../../../_components/inquiry-facts";
import { Panel } from "../../../_components/panel";
import { orNotFound, pageId } from "../../../_data/not-found";
import { requireCustomer } from "../../../_data/session";
import { SupplementForm } from "./supplement-form";

export const metadata: Metadata = { title: "需求详情" };

/** 每种状态告诉客户现在在做什么、需不需要他做事。 */
const explanations: Record<InquiryStatus, string> = {
  new: `已收到，${businessDefaults.responseCommitment}。`,
  evaluating: "我们正在看资料、确认范围，有问题会联系您。",
  awaiting_info: "请按下面的说明补充资料，补充后我们继续评估。",
  quoted: "报价已经给出，请查看后答复。",
  won: "已经确认合作，进展请看项目。",
  closed: "这条需求已关闭。需要继续时请联系我们，或提交新的需求。",
  invalid: "这条需求没有受理。如有疑问请联系我们。",
};

export default async function MyInquiryPage({ params }: PageProps<"/portal/inquiries/[id]">) {
  const actor = await requireCustomer();
  const inquiry = await orNotFound(getMyInquiry(actor, await pageId(params)));
  const { id, number, status, attachments, history } = inquiry;
  const quoteId = await findMyLatestQuote(actor, id);
  return (
    <>
      <Breadcrumb
        items={[{ label: "我的需求", href: routes.portalInquiries }, { label: number }]}
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1 tabular-nums">{number}</h1>
        <StatusBadge kind="inquiry" state={status} />
      </div>
      <p className="mt-2">{explanations[status]}</p>
      {quoteId ? (
        <Button asChild variant={status === "quoted" ? "primary" : "secondary"} className="mt-4">
          <Link href={portalQuoteHref(quoteId)}>查看报价</Link>
        </Button>
      ) : null}
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        <div className="grid min-w-0 gap-6">
          {status === "awaiting_info" ? (
            <Panel title="补充资料">
              {inquiry.missingInfo ? (
                <Alert title="需要补充" className="mb-6">
                  <span className="whitespace-pre-line">{inquiry.missingInfo}</span>
                </Alert>
              ) : null}
              <SupplementForm inquiryId={id} />
            </Panel>
          ) : null}
          <Panel title="附件">
            {attachments.length > 0 ? (
              <AttachmentList items={attachments} />
            ) : (
              <p>还没有附件。有图纸或现场照片，报价会更准。</p>
            )}
            {isOpen(status) && status !== "awaiting_info" ? (
              <div className="mt-5 border-t border-border pt-5">
                <AttachmentUploader target={{ inquiryId: id, permit: false }} />
              </div>
            ) : null}
          </Panel>
          <Panel title="项目情况">
            <InquiryFacts inquiry={inquiry} />
          </Panel>
        </div>
        <div className="grid min-w-0 gap-6">
          <Panel title="进度">
            <Timeline
              items={history.map((entry, index) => ({
                id: entry.id,
                title: inquiryWorkflow[entry.to].label,
                state: index === history.length - 1 && isOpen(status) ? "current" : "done",
                time: formatDateTime(entry.createdAt),
              }))}
            />
          </Panel>
          <Panel title="联系方式">
            <FactList
              facts={[
                ["联系人", inquiry.contactName],
                ["手机号", inquiry.phone],
                ["邮箱", inquiry.email],
              ]}
            />
            <p className="mt-4 text-sm">需要修改时，请联系我们。</p>
          </Panel>
        </div>
      </div>
    </>
  );
}
