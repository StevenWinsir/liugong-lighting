import type { Metadata } from "next";
import Link from "next/link";
import { DateTime, formatDateTime } from "@/components/business/date-time";
import { StatusBadge } from "@/components/business/status-badge";
import { Timeline } from "@/components/business/timeline";
import { telHref } from "@/components/tel-href";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { followUpMethods } from "@/config/business";
import { adminCustomerHref, adminInquiryEditHref, adminQuoteHref, routes } from "@/config/routes";
import { inquiryWorkflow } from "@/config/workflow";
import { getWorksStatement } from "@/modules/content";
import { can, listStaff, type Actor } from "@/modules/identity";
import {
  getInquiry,
  isOpen,
  type FollowUpItem,
  type InquiryDetail,
  type InquiryStatus,
} from "@/modules/inquiry";
import { listInquiryQuotes } from "@/modules/quote";
import { AttachmentList } from "../../../_components/attachment-list";
import { AttachmentUploader } from "../../../_components/attachment-uploader";
import { FactList, InquiryFacts } from "../../../_components/inquiry-facts";
import { Panel } from "../../../_components/panel";
import { QuoteVersions } from "../../../_components/quote-extras";
import { orNotFound, pageId } from "../../../_data/not-found";
import { requireStaff } from "../../../_data/session";
import { CreateQuote } from "../../_components/create-quote";
import {
  ChangeAssignee,
  FollowUpForm,
  RemoveAttachment,
  SendStatement,
  TransitionButtons,
} from "./inquiry-actions";

export const metadata: Metadata = { title: "询单详情" };

export default async function InquiryPage({ params }: PageProps<"/admin/inquiries/[id]">) {
  const actor = await requireStaff("inquiry.view");
  const [inquiry, members, statement] = await Promise.all([
    pageId(params).then((id) => orNotFound(getInquiry(actor, id))),
    listStaff(),
    getWorksStatement(),
  ]);
  const { id, number, status, version, canHandle, assigneeId } = inquiry;
  const staff = members.map((member) => ({ value: member.id, label: member.name }));
  const isAdmin = can(actor, "content.manage");
  return (
    <>
      <Breadcrumb items={[{ label: "询单", href: routes.adminInquiries }, { label: number }]} />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1 tabular-nums">{number}</h1>
        <StatusBadge kind="inquiry" state={status} />
      </div>
      <p className="mt-1">
        <DateTime value={inquiry.createdAt} />
        {inquiry.enteredBy ? `，由${inquiry.enteredBy}录入` : "，客户在官网提交"}
      </p>
      {inquiry.nextStatuses.length > 0 ? (
        <div className="mt-5 flex flex-wrap gap-3">
          <TransitionButtons
            inquiryId={id}
            version={version}
            status={status}
            next={inquiry.nextStatuses}
            assigneeId={assigneeId}
            staff={staff}
          />
        </div>
      ) : null}
      {status === "awaiting_info" && inquiry.missingInfo ? (
        <Alert title="正在等客户补充" className="mt-5 max-w-3xl">
          <span className="whitespace-pre-line">{inquiry.missingInfo}</span>
        </Alert>
      ) : null}
      {inquiry.closeReason ? (
        <Alert title={`${inquiryWorkflow[status].label}的原因`} className="mt-5 max-w-3xl">
          {inquiry.closeReason}
        </Alert>
      ) : null}

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="grid min-w-0 gap-6">
          <Panel
            title="项目情况"
            action={
              canHandle ? (
                <Button asChild variant="secondary">
                  <Link href={adminInquiryEditHref(id)}>修改资料</Link>
                </Button>
              ) : null
            }
          >
            <InquiryFacts inquiry={inquiry} />
          </Panel>
          <Panel title="附件">
            {inquiry.attachments.length > 0 ? (
              <AttachmentList
                items={inquiry.attachments}
                actionFor={({ fileId, name }) =>
                  isAdmin ? <RemoveAttachment inquiryId={id} fileId={fileId} name={name} /> : null
                }
              />
            ) : (
              <p>客户还没有上传附件。</p>
            )}
            {canHandle && isOpen(status) ? (
              <details className="mt-4 border-t border-border pt-4">
                <summary className="flex min-h-11 cursor-pointer items-center font-medium text-link">
                  代客户上传
                </summary>
                <p className="mb-4 text-sm">客户用微信或邮件发来的资料，可以传到这里。</p>
                <AttachmentUploader target={{ inquiryId: id, permit: false }} />
              </details>
            ) : null}
          </Panel>
          <Panel title="跟进记录">
            {canHandle ? (
              // 保存后最新一条变化，换一张空表单
              <FollowUpForm
                key={inquiry.followUps[0]?.id ?? "first"}
                inquiryId={id}
                status={status}
              />
            ) : (
              <p>只有负责人和管理员可以写跟进记录。</p>
            )}
            <FollowUps items={inquiry.followUps} />
          </Panel>
        </div>
        <div className="grid min-w-0 gap-6">
          <Panel title="联系方式">
            <Contact inquiry={inquiry} />
            {canHandle && inquiry.contactVisible ? (
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-5">
                {statement && inquiry.email ? (
                  <SendStatement inquiryId={id} email={inquiry.email} statement={statement} />
                ) : (
                  <p className="text-sm">
                    {inquiry.email
                      ? "还没有填写作品说明，管理员在“设置”里填写后，可以在这里发给客户。"
                      : "客户没有留邮箱，不能发送作品说明。"}
                  </p>
                )}
                {inquiry.customerId && can(actor, "profile.manage") ? (
                  <Button asChild variant="ghost">
                    <Link href={adminCustomerHref(inquiry.customerId)}>客户档案</Link>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Panel>
          <QuotePanel actor={actor} inquiryId={id} status={status} />
          <Panel
            title="负责人"
            action={
              canHandle && status !== "new" && isOpen(status) ? (
                <ChangeAssignee
                  inquiryId={id}
                  version={version}
                  assigneeId={assigneeId}
                  staff={staff}
                />
              ) : null
            }
          >
            <FactList
              facts={[
                ["负责人", inquiry.assignee ?? "未分派"],
                ["下次跟进", inquiry.nextFollowUpOn ?? "没有约定"],
              ]}
            />
          </Panel>
          <Panel title="状态记录">
            <History inquiry={inquiry} />
          </Panel>
        </div>
      </div>
    </>
  );
}

/** 这条询单的报价：看各个版本，编制新的。 */
async function QuotePanel({
  actor,
  inquiryId,
  status,
}: {
  actor: Actor;
  inquiryId: string;
  status: InquiryStatus;
}) {
  const versions = await listInquiryQuotes(actor, inquiryId);
  const canQuote = ["evaluating", "awaiting_info", "quoted"].includes(status);
  const hasDraft = versions.some((version) => version.status === "draft");
  const hasSent = versions.some((version) => version.sentAt);
  return (
    <Panel title="报价">
      {versions.length > 0 ? (
        <QuoteVersions current={null} versions={versions} hrefFor={adminQuoteHref} />
      ) : (
        <p>
          {canQuote
            ? "还没有报价。客户名称、项目和所需服务会自动带入。"
            : status === "new"
              ? "开始评估后可以编制报价。"
              : "没有报价。"}
        </p>
      )}
      {canQuote ? (
        <div className="mt-4">
          <CreateQuote
            inquiryId={inquiryId}
            label={hasDraft ? "打开草稿" : hasSent ? "新建版本" : "编制报价"}
          />
        </div>
      ) : null}
    </Panel>
  );
}

function Contact({ inquiry }: { inquiry: InquiryDetail }) {
  const { contactName, phone, email, contactVisible, sourcePage } = inquiry;
  const facts: [string, React.ReactNode][] = [["联系人", contactName]];
  if (contactVisible) {
    facts.push(
      [
        "手机号",
        phone ? (
          <a href={telHref(phone)} className="text-link tabular-nums underline underline-offset-4">
            {phone}
          </a>
        ) : null,
      ],
      [
        "邮箱",
        email ? (
          <a href={`mailto:${email}`} className="break-all text-link underline underline-offset-4">
            {email}
          </a>
        ) : null,
      ],
    );
  }
  if (sourcePage) facts.push(["来源页面", sourcePage]);
  return (
    <>
      <FactList facts={facts} />
      {contactVisible ? null : <p className="mt-4 text-sm">电话和邮箱只有负责人和管理员能看到。</p>}
    </>
  );
}

function FollowUps({ items }: { items: readonly FollowUpItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul aria-label="跟进记录" className="mt-6 divide-y divide-border border-t border-border">
      {items.map((item) => (
        <li key={item.id} className="py-4">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Badge>{followUpMethods[item.method]}</Badge>
            <span className="text-heading">{item.author}</span>
            <DateTime value={item.createdAt} />
          </p>
          <p className="mt-2 break-words whitespace-pre-line text-heading">{item.content}</p>
          {item.statementText ? (
            <details className="mt-1 text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center text-link">
                发送的全文（版本 {item.statementVersion}）
              </summary>
              <p className="whitespace-pre-line">{item.statementText}</p>
            </details>
          ) : null}
          {item.nextFollowUpOn ? (
            <p className="mt-1 text-sm tabular-nums">约定 {item.nextFollowUpOn} 再跟进</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function History({ inquiry: { history, status } }: { inquiry: InquiryDetail }) {
  return (
    <Timeline
      items={history.map((entry, index) => ({
        id: entry.id,
        title: inquiryWorkflow[entry.to].label,
        state: index === history.length - 1 && isOpen(status) ? "current" : "done",
        time: formatDateTime(entry.createdAt),
        detail: (
          <>
            <p>{entry.actor ?? "客户（未登录）"}</p>
            {entry.reason ? <p className="whitespace-pre-line">{entry.reason}</p> : null}
          </>
        ),
      }))}
    />
  );
}
