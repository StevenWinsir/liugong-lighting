import type { Metadata } from "next";
import { Inbox } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { listMyInquiries } from "@/modules/inquiry";
import { requireCustomer } from "../_data/session";
import { InquiryCards } from "./_components/inquiry-cards";

export const metadata: Metadata = { title: "客户门户" };

/** 概览：先列需要客户处理的，再列最近的需求。 */
export default async function PortalHome() {
  const actor = await requireCustomer();
  const { items, awaiting } = await listMyInquiries(actor, 1);
  const recent = items.filter(({ status }) => status !== "awaiting_info").slice(0, 5);
  return (
    <>
      <h1 className="text-h1">{actor.name ? `${actor.name}，您好` : "您好"}</h1>
      {items.length === 0 ? (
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
        <div className="mt-6 grid gap-8">
          {awaiting.length > 0 ? (
            <section aria-labelledby="awaiting-title">
              <h2 id="awaiting-title" className="text-h3">
                需要您补充资料
              </h2>
              <p className="mt-1 mb-4">补充后我们才能继续评估和报价。</p>
              <InquiryCards label="需要补充资料的需求" items={awaiting} />
            </section>
          ) : null}
          {recent.length > 0 ? (
            <section aria-labelledby="recent-title">
              <h2 id="recent-title" className="mb-4 text-h3">
                最近的需求
              </h2>
              <InquiryCards label="最近的需求" items={recent} />
            </section>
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
