import { CircleHelp } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/business/empty-state";
import { Badge } from "@/components/ui/badge";
import { routes } from "@/config/routes";
import { listManagedFaqs } from "@/modules/content";
import { requireStaff } from "../../../_data/session";
import { ContentNav } from "../content-nav";
import { DeleteFaq, FaqDialog } from "./faq-dialog";

export const metadata: Metadata = { title: "常见问题" };

export default async function FaqsPage() {
  const actor = await requireStaff("content.manage");
  const faqs = await listManagedFaqs(actor);
  const nextOrder = Math.max(0, ...faqs.map(({ sortOrder }) => sortOrder)) + 10;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1">内容</h1>
        <FaqDialog nextOrder={nextOrder} />
      </div>
      <div className="mt-5">
        <ContentNav current={routes.adminFaqs} />
      </div>
      <p className="mt-5">官网首页的常见问题，按下面的顺序显示。没有勾选“在官网显示”的只有这里能看到。</p>
      {faqs.length > 0 ? (
        <ul aria-label="常见问题" className="mt-4 grid gap-3">
          {faqs.map((faq) => (
            <li key={faq.id} className="rounded-card border border-border bg-background p-5">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-h3">{faq.question}</h2>
                {faq.isPublished ? <Badge tone="success">已发布</Badge> : <Badge>未发布</Badge>}
              </div>
              <p className="mt-2 max-w-prose whitespace-pre-line">{faq.answer}</p>
              <div className="mt-2 -ml-3 flex">
                <FaqDialog faq={faq} nextOrder={nextOrder} />
                <DeleteFaq id={faq.id} question={faq.question} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-4">
          <EmptyState
            icon={CircleHelp}
            title="还没有常见问题"
            description="把客户经常问的写在这里，会显示在官网首页。"
          />
        </div>
      )}
    </>
  );
}
