import type { Metadata } from "next";
import { Inbox } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/business/empty-state";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { listMyInquiries } from "@/modules/inquiry";
import { listAwaitingReviews, listMyProjects } from "@/modules/project";
import { listAwaitingQuotes } from "@/modules/quote";
import { requireCustomer } from "../_data/session";
import { InquiryCards } from "./_components/inquiry-cards";
import { ProjectCards, ReviewCards } from "./_components/project-cards";
import { QuoteCards } from "./_components/quote-cards";

export const metadata: Metadata = { title: "客户门户" };

/** 概览：等客户处理的一律排在最前面（R7-11），再列项目和最近的需求。 */
export default async function PortalHome() {
  const actor = await requireCustomer();
  // 需求先读：它会把登录前提交的归到这位客户名下，后面的报价和项目以此为准
  const { items, awaiting } = await listMyInquiries(actor, 1);
  const [quotes, reviews, projects] = await Promise.all([
    listAwaitingQuotes(actor),
    listAwaitingReviews(actor),
    listMyProjects(actor, 1),
  ]);
  const todo = quotes.length + reviews.length + awaiting.length;
  const isEmpty = items.length === 0 && projects.items.length === 0;
  const recent = items.filter(({ status }) => status !== "awaiting_info").slice(0, 5);
  return (
    <>
      <h1 className="text-h1">{actor.name ? `${actor.name}，您好` : "您好"}</h1>
      {isEmpty ? (
        <div className="mt-6">
          <EmptyState
            icon={Inbox}
            title="还没有需求记录"
            description="提交项目需求后，进展、报价和成果都会显示在这里。登录前提交过的，请用当时填写的邮箱登录。"
            action={
              <Button asChild>
                <Link href={routes.inquiry}>提交需求</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-2 grid gap-10">
          <p>{todo > 0 ? `有 ${todo} 件事需要您处理。` : "目前没有需要您处理的事。"}</p>
          {quotes.length > 0 ? (
            <Section title="等您答复的报价" hint="核对后接受，或告诉我们哪里需要调整。">
              <QuoteCards label="等您答复的报价" items={quotes} />
            </Section>
          ) : null}
          {reviews.length > 0 ? (
            <Section title="等您审核的成果" hint="查看后确认，或提出修改意见。">
              <ReviewCards items={reviews} />
            </Section>
          ) : null}
          {awaiting.length > 0 ? (
            <Section title="需要您补充资料" hint="补充后我们才能继续评估和报价。">
              <InquiryCards label="需要补充资料的需求" items={awaiting} />
            </Section>
          ) : null}
          {projects.items.length > 0 ? (
            <Section title="我的项目">
              <ProjectCards label="我的项目" items={projects.items.slice(0, 5)} />
            </Section>
          ) : null}
          {recent.length > 0 ? (
            <Section title="最近的需求">
              <InquiryCards label="最近的需求" items={recent} />
            </Section>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="secondary">
              <Link href={routes.portalInquiries}>全部需求</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href={routes.inquiry}>提交新的需求</Link>
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="text-h3">{title}</h2>
      {hint ? <p className="mt-1">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
