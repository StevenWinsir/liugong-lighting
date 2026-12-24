import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { z } from "zod";
import { EmptyState } from "@/components/business/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { routes } from "@/config/routes";
import { listMyQuotes } from "@/modules/quote";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireCustomer } from "../../_data/session";
import { QuoteCards } from "../_components/quote-cards";

export const metadata: Metadata = { title: "报价" };

const querySchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).catch(1) });

export default async function MyQuotesPage({ searchParams }: PageProps<"/portal/quotes">) {
  const actor = await requireCustomer();
  const { page } = querySchema.parse(await readSearchParams(searchParams));
  const { items, pageCount } = await listMyQuotes(actor, page);
  return (
    <>
      <h1 className="text-h1">报价</h1>
      <div className="mt-6">
        {items.length > 0 ? (
          <QuoteCards label="我的报价" items={items} />
        ) : (
          <EmptyState
            icon={FileText}
            title="还没有报价"
            description="我们评估完您的需求后，报价会显示在这里，并发邮件通知您。"
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination
          page={page}
          pageCount={pageCount}
          hrefFor={(target) => listHref(routes.portalQuotes, { page: target })}
        />
      </div>
    </>
  );
}
