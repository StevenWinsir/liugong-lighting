import { FileText, Search } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { EmptyState } from "@/components/business/empty-state";
import { Money } from "@/components/business/money";
import { StatusBadge } from "@/components/business/status-badge";
import { Button } from "@/components/ui/button";
import { FilterLinks } from "@/components/ui/filter-links";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { adminQuoteHref, routes } from "@/config/routes";
import { quoteWorkflow } from "@/config/workflow";
import { listQuotes, quoteListSchema, type QuoteStatus } from "@/modules/quote";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";

export const metadata: Metadata = { title: "报价" };

export default async function QuotesPage({ searchParams }: PageProps<"/admin/quotes">) {
  const actor = await requireStaff("quote.draft");
  const query = quoteListSchema.parse(await readSearchParams(searchParams));
  const { items, counts, total, pageCount } = await listQuotes(actor, query);
  const { status, q } = query;
  const hrefFor = (target: { status?: QuoteStatus; page?: number }) =>
    listHref(routes.adminQuotes, { q, ...target });
  const statuses = Object.entries(quoteWorkflow) as [QuoteStatus, { label: string }][];
  const filtered = Boolean(status || q);
  return (
    <>
      <h1 className="text-h1">报价</h1>
      <p className="mt-2">报价从询单里编制：打开评估中的询单，点“编制报价”。</p>
      <Form
        key={q}
        action={routes.adminQuotes}
        role="search"
        className="mt-6 flex flex-wrap items-end gap-3"
      >
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <label className="min-w-60 grow text-sm font-medium text-heading">
          搜索
          <Input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="报价编号、询单编号、项目、客户"
            className="mt-1"
          />
        </label>
        <Button type="submit" variant="secondary">
          <Search aria-hidden className="size-5" />
          筛选
        </Button>
        {filtered ? (
          <Button asChild variant="ghost">
            <Link href={routes.adminQuotes}>清除条件</Link>
          </Button>
        ) : null}
      </Form>
      <div className="mt-5">
        <FilterLinks
          label="按状态筛选"
          items={[
            { label: "当前版本", href: hrefFor({}), active: !status, count: total },
            ...statuses.map(([key, { label }]) => ({
              label,
              href: hrefFor({ status: key }),
              active: status === key,
              count: counts[key],
            })),
          ]}
        />
      </div>
      <div className="mt-4">
        {items.length > 0 ? (
          <div className="rounded-card bg-background">
            <Table label="报价列表">
              <thead>
                <TableRow>
                  <TableHead>编号</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>项目与客户</TableHead>
                  <TableHead numeric>总额</TableHead>
                  <TableHead>有效期到</TableHead>
                  <TableHead>发送时间</TableHead>
                </TableRow>
              </thead>
              <tbody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Link
                        href={adminQuoteHref(item.id)}
                        className="inline-flex min-h-11 items-center font-medium text-link tabular-nums underline underline-offset-4"
                      >
                        {item.number} 第 {item.versionNumber} 版
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge kind="quote" state={item.status} />
                    </TableCell>
                    <TableCell className="min-w-40 whitespace-normal">
                      <span className="text-heading">{item.title}</span>
                      <span className="block">{item.recipient}</span>
                    </TableCell>
                    <TableCell numeric>
                      <Money fen={item.total} />
                    </TableCell>
                    <TableCell className="tabular-nums">{item.validUntil ?? "—"}</TableCell>
                    <TableCell>{item.sentAt ? <DateTime value={item.sentAt} /> : "—"}</TableCell>
                  </TableRow>
                ))}
              </tbody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={FileText}
            title={filtered ? "没有符合条件的报价" : "还没有报价"}
            description={
              filtered ? "换个条件，或清除条件查看全部。" : "打开评估中的询单，就可以编制报价。"
            }
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination
          page={query.page}
          pageCount={pageCount}
          hrefFor={(page) => hrefFor({ status, page })}
        />
      </div>
    </>
  );
}
