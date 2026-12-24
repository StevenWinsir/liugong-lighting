import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { routes } from "@/config/routes";
import { can, type Actor } from "@/modules/identity";
import { getInquiryBoard } from "@/modules/inquiry";
import {
  inboxQuerySchema,
  listInbox,
  listMailTroubles,
  listTroubledDeliveries,
} from "@/modules/notification";
import { getJobOverview } from "@/modules/operation";
import { getProjectBoard } from "@/modules/project";
import { getQuoteBoard } from "@/modules/quote";
import { InboxList } from "../_components/inbox-list";
import { listHref, readSearchParams } from "../_data/search-params";
import { requireStaff } from "../_data/session";
import { InquiryTable } from "./_components/inquiry-table";

/** 工作台（R6-11）：异常任务、待处理的新询单、今天该跟进的，报价和项目的待办数量，最后是站内通知。 */
export default async function AdminHome({ searchParams }: PageProps<"/admin">) {
  const actor = await requireStaff();
  const { page } = inboxQuerySchema.parse(await readSearchParams(searchParams));
  const isAdmin = can(actor, "content.manage");
  const [{ counts, fresh, due }, quotes, projects, inbox, troubles] = await Promise.all([
    getInquiryBoard(actor),
    getQuoteBoard(actor),
    getProjectBoard(actor),
    listInbox(actor, page),
    isAdmin ? listTroubles(actor) : [],
  ]);
  const inquiries = (params: Record<string, string>) => listHref(routes.adminInquiries, params);
  // 与各数字的统计范围一致：设计师只看自己负责的
  const scope: Record<string, string> = isAdmin ? {} : { assignee: "mine" };
  return (
    <>
      <h1 className="text-h1">工作台</h1>
      {troubles.length > 0 ? (
        <Alert
          tone="danger"
          title="有异常需要处理"
          className="mt-6"
          action={
            <Button asChild variant="secondary">
              <Link href={routes.adminJobs}>去处理</Link>
            </Button>
          }
        >
          {troubles.join("；")}。
        </Alert>
      ) : null}

      <ul aria-label="待办数量" className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Count label="新提交的询单" value={counts.fresh} href={inquiries({ status: "new" })} />
        <Count
          label="今天该跟进"
          value={counts.due}
          href={inquiries({ ...scope, follow: "due" })}
        />
        <Count
          label="等客户补充"
          value={counts.awaiting}
          href={inquiries({ ...scope, status: "awaiting_info" })}
        />
        <Count label="我负责的" value={counts.mine} href={inquiries({ assignee: "mine" })} />
        <Count
          label="等客户答复的报价"
          value={quotes.waiting}
          href={listHref(routes.adminQuotes, { status: "sent" })}
        />
        <Count
          label="待启动的项目"
          value={projects.pending}
          href={listHref(routes.adminProjects, { status: "pending" })}
        />
        <Count
          label="客户要求修改的成果"
          value={projects.changesRequested}
          href={listHref(routes.adminProjects, { status: "in_progress" })}
        />
        <Count
          label="超过计划交付日"
          value={projects.overdue}
          href={listHref(routes.adminProjects, { status: "in_progress" })}
        />
      </ul>

      {quotes.unanswered > 0 ? (
        <Alert
          tone="warning"
          title={`${quotes.unanswered} 份报价被拒绝或已过期，还没有处理`}
          className="mt-6"
          action={
            <Button asChild variant="secondary">
              <Link href={routes.adminQuotes}>查看报价</Link>
            </Button>
          }
        >
          重新报价，或把询单关闭。
        </Alert>
      ) : null}

      <section aria-labelledby="fresh-title" className="mt-10">
        <h2 id="fresh-title" className="mb-4 text-h3">
          待处理的新询单
        </h2>
        {fresh.length > 0 ? (
          <InquiryTable label="待处理的新询单" items={fresh} />
        ) : (
          <EmptyState
            icon={CircleCheck}
            title="没有待处理的新询单"
            description="客户提交需求后会出现在这里，先来的排在前面。"
          />
        )}
      </section>

      {due.length > 0 ? (
        <section aria-labelledby="due-title" className="mt-10">
          <h2 id="due-title" className="mb-4 text-h3">
            今天该跟进
          </h2>
          <InquiryTable label="今天该跟进" items={due} />
        </section>
      ) : null}

      <section aria-labelledby="inbox-title" className="mt-10">
        <h2 id="inbox-title" className="text-h3">
          通知
        </h2>
        {inbox.pageCount > 0 ? <InboxList inbox={inbox} /> : <p className="mt-2">还没有通知。</p>}
        <div className="mt-4">
          <Pagination
            page={page}
            pageCount={inbox.pageCount}
            hrefFor={(target) => listHref(routes.admin, { page: target })}
          />
        </div>
      </section>
    </>
  );
}

function Count({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <li>
      <Link
        href={href}
        className="block h-full rounded-card border border-border bg-background p-4 transition-colors hover:border-control"
      >
        <span className="block text-sm">{label}</span>
        <span className="mt-1 block text-h2 tabular-nums text-heading">{value}</span>
      </Link>
    </li>
  );
}

async function listTroubles(actor: Actor): Promise<string[]> {
  const [{ counts }, deliveries, mail] = await Promise.all([
    getJobOverview(actor, { group: "failed", page: 1 }),
    listTroubledDeliveries(actor, 1),
    listMailTroubles(actor),
  ]);
  return [
    counts.failed > 0 && `${counts.failed} 个后台任务失败`,
    deliveries.total > 0 && `${deliveries.total} 条通知没有送达`,
    mail.length > 0 && `${mail.length} 个客户邮箱一直收不到邮件，请改用电话联系`,
  ].filter((text) => typeof text === "string");
}
