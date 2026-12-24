import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { adminQuoteHref, routes } from "@/config/routes";
import { getQuote } from "@/modules/quote";
import { formatDecimal } from "@/modules/quote/client";
import { orNotFound, pageId } from "../../../../_data/not-found";
import { requireStaff } from "../../../../_data/session";
import { QuoteEditor } from "./quote-editor";

export const metadata: Metadata = { title: "编辑报价" };

export default async function EditQuotePage({ params }: PageProps<"/admin/quotes/[id]/edit">) {
  const actor = await requireStaff("quote.draft");
  const quote = await orNotFound(getQuote(actor, await pageId(params)));
  const { id, number, versionNumber } = quote;
  if (quote.status !== "draft") redirect(adminQuoteHref(id));
  const name = `${number} 第 ${versionNumber} 版`;
  return (
    <>
      <Breadcrumb
        items={[
          { label: "报价", href: routes.adminQuotes },
          { label: name, href: adminQuoteHref(id) },
          { label: "编辑" },
        ]}
      />
      <h1 className="mt-2 text-h1">编辑报价</h1>
      <p className="mt-1 tabular-nums">{name}</p>
      <div className="mt-6 max-w-5xl">
        <QuoteEditor
          quoteId={id}
          version={quote.version}
          initial={{
            title: quote.title,
            recipient: quote.recipient,
            items: quote.items.map((item) => ({
              name: item.name,
              description: item.description,
              quantity: formatDecimal(item.quantity, 2),
              unit: item.unit,
              // 单价还没填时留空，避免把 0 当成已经填好
              unitPrice: item.unitPrice === 0 ? "" : formatDecimal(item.unitPrice, 2),
            })),
            discount: quote.discount === 0 ? "" : formatDecimal(quote.discount, 2),
            taxRate: quote.taxRate === null ? "" : formatDecimal(quote.taxRate, 2),
            paymentMilestones: quote.paymentMilestones.map((milestone) => ({
              name: milestone.name,
              percent: String(milestone.percent),
            })),
            includedRevisions: String(quote.includedRevisions),
            validDays: String(quote.validDays),
            schedule: quote.schedule,
            notes: quote.notes,
            internalNote: quote.internalNote,
          }}
        />
      </div>
    </>
  );
}
