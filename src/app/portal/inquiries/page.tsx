import type { Metadata } from "next";
import { Inbox } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { routes } from "@/config/routes";
import { listMyInquiries, myInquiryListSchema } from "@/modules/inquiry";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireCustomer } from "../../_data/session";
import { InquiryCards } from "../_components/inquiry-cards";

export const metadata: Metadata = { title: "我的需求" };

export default async function MyInquiriesPage({ searchParams }: PageProps<"/portal/inquiries">) {
  const actor = await requireCustomer();
  const { page } = myInquiryListSchema.parse(await readSearchParams(searchParams));
  const { items, pageCount } = await listMyInquiries(actor, page);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1">我的需求</h1>
        <Button asChild>
          <Link href={routes.inquiry}>提交需求</Link>
        </Button>
      </div>
      <div className="mt-6">
        {items.length > 0 ? (
          <InquiryCards label="我的需求" items={items} />
        ) : (
          <EmptyState
            icon={Inbox}
            title="没有需求记录"
            description="登录前提交过的，请用当时填写的邮箱登录，就会显示在这里。"
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination
          page={page}
          pageCount={pageCount}
          hrefFor={(target) => listHref(routes.portalInquiries, { page: target })}
        />
      </div>
    </>
  );
}
