import { Search, Users } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { EmptyState } from "@/components/business/empty-state";
import { Button } from "@/components/ui/button";
import { FilterLinks } from "@/components/ui/filter-links";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { customerSources, customerTypes } from "@/config/business";
import { adminCustomerHref, routes } from "@/config/routes";
import { customerListSchema, listCustomers, type CustomerRow } from "@/modules/identity";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";

export const metadata: Metadata = { title: "客户" };

export default async function CustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  const actor = await requireStaff("profile.manage");
  const query = customerListSchema.parse(await readSearchParams(searchParams));
  const { items, total, pageCount } = await listCustomers(actor, query);
  const hrefFor = (source?: string, page?: number) =>
    listHref(routes.adminCustomers, { q: query.q, source, page });
  const filtered = Boolean(query.q || query.source);
  return (
    <>
      <h1 className="text-h1">客户</h1>
      <p className="mt-2">客户第一次用邮箱登录时自动建档。没有登录过的客户，资料在各自的询单里。</p>
      <Form
        key={query.q}
        action={routes.adminCustomers}
        role="search"
        className="mt-6 flex max-w-2xl flex-wrap items-end gap-3"
      >
        {query.source ? <input type="hidden" name="source" value={query.source} /> : null}
        <label className="min-w-60 grow text-sm font-medium text-heading">
          搜索
          <Input
            type="search"
            name="q"
            defaultValue={query.q}
            placeholder="联系人、单位、电话、邮箱、城市"
            className="mt-1"
          />
        </label>
        <Button type="submit" variant="secondary">
          <Search aria-hidden className="size-5" />
          搜索
        </Button>
        {filtered ? (
          <Button asChild variant="ghost">
            <Link href={routes.adminCustomers}>清除条件</Link>
          </Button>
        ) : null}
      </Form>
      <div className="mt-5">
        <FilterLinks
          label="按来源筛选"
          items={[
            { label: "全部来源", href: hrefFor(), active: !query.source },
            ...Object.entries(customerSources).map(([source, label]) => ({
              label,
              href: hrefFor(source),
              active: query.source === source,
            })),
          ]}
        />
      </div>
      <p className="mt-4 text-sm tabular-nums">共 {total} 位</p>
      <div className="mt-2">
        {items.length > 0 ? (
          <CustomerTable items={items} />
        ) : (
          <EmptyState
            icon={Users}
            title={filtered ? "没有符合条件的客户" : "还没有客户"}
            description={
              filtered ? "换个条件，或清除条件查看全部。" : "客户在官网登录后，会自动出现在这里。"
            }
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination
          page={query.page}
          pageCount={pageCount}
          hrefFor={(page) => hrefFor(query.source, page)}
        />
      </div>
    </>
  );
}

function CustomerTable({ items }: { items: readonly CustomerRow[] }) {
  return (
    <div className="rounded-card bg-background">
      <Table label="客户列表">
        <thead>
          <TableRow>
            <TableHead>客户</TableHead>
            <TableHead>单位</TableHead>
            <TableHead>电话</TableHead>
            <TableHead>类型</TableHead>
            <TableHead>来源</TableHead>
            <TableHead>城市</TableHead>
            <TableHead>建档时间</TableHead>
          </TableRow>
        </thead>
        <tbody>
          {items.map((customer) => (
            <TableRow key={customer.id}>
              <TableCell>
                <Link
                  href={adminCustomerHref(customer.id)}
                  className="inline-flex min-h-11 items-center font-medium text-link underline underline-offset-4"
                >
                  {customer.contactName || customer.email}
                </Link>
                {customer.contactName ? <span className="block">{customer.email}</span> : null}
              </TableCell>
              <TableCell>{customer.company ?? "—"}</TableCell>
              <TableCell className="tabular-nums">{customer.contactPhone ?? "—"}</TableCell>
              <TableCell>
                {customer.customerType ? customerTypes[customer.customerType] : "—"}
              </TableCell>
              <TableCell>{customerSources[customer.source]}</TableCell>
              <TableCell>{customer.city ?? "—"}</TableCell>
              <TableCell>
                <DateTime value={customer.createdAt} />
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
