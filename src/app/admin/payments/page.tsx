import { Search, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Money } from "@/components/business/money";
import { StatusBadge } from "@/components/business/status-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FilterLinks } from "@/components/ui/filter-links";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { adminProjectFinanceHref, routes } from "@/config/routes";
import { getReceivables, listPayments, paymentListSchema, type PaymentState } from "@/modules/finance";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";

export const metadata: Metadata = { title: "收款" };

const states: Record<PaymentState, string> = { open: "未收齐", overdue: "已逾期", settled: "已收齐" };

export default async function PaymentsPage({ searchParams }: PageProps<"/admin/payments">) {
  const actor = await requireStaff("finance.manage");
  const query = paymentListSchema.parse(await readSearchParams(searchParams));
  const [{ items, counts, pageCount }, totals] = await Promise.all([
    listPayments(actor, query),
    getReceivables(actor),
  ]);
  const { state, q } = query;
  const hrefFor = (target: { state?: PaymentState; page?: number }) =>
    listHref(routes.adminPayments, { q, ...target });
  const cards = [
    ["合同总额", totals.contracted],
    ["已收", totals.received],
    ["未收", totals.outstanding],
    ["其中已逾期", totals.overdue],
  ] as const;
  return (
    <>
      <h1 className="text-h1">收款</h1>
      <p className="mt-2">每个收款节点一行，点项目编号登记合同、收款和发票。已终止的项目不计入。</p>
      <dl className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {cards.map(([label, fen]) => (
          <div key={label} className="rounded-card border border-border bg-background p-4">
            <dt className="text-sm">{label}</dt>
            <dd className="mt-1">
              <Money fen={fen} className="text-h3" />
            </dd>
          </div>
        ))}
      </dl>
      {totals.missingContracts > 0 ? (
        <Alert tone="warning" className="mt-4" title={`有 ${totals.missingContracts} 个项目还没有登记合同`}>
          它们的款项没有计入上面的数字。请到
          <Link href={routes.adminProjects} className="text-link underline underline-offset-4">
            项目
          </Link>
          里打开项目，点“合同与收款”登记。
        </Alert>
      ) : null}
      <Form
        key={q}
        action={routes.adminPayments}
        role="search"
        className="mt-6 flex flex-wrap items-end gap-3"
      >
        <input type="hidden" name="state" value={state} />
        <label className="min-w-60 grow text-sm font-medium text-heading">
          搜索
          <Input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="项目编号、名称、合同编号、客户"
            className="mt-1"
          />
        </label>
        <Button type="submit" variant="secondary">
          <Search aria-hidden className="size-5" />
          筛选
        </Button>
        {q ? (
          <Button asChild variant="ghost">
            <Link href={routes.adminPayments}>清除条件</Link>
          </Button>
        ) : null}
      </Form>
      <div className="mt-5">
        <FilterLinks
          label="按收款情况筛选"
          items={(Object.keys(states) as PaymentState[]).map((key) => ({
            label: states[key],
            href: hrefFor({ state: key }),
            active: state === key,
            count: counts[key],
          }))}
        />
      </div>
      <div className="mt-4">
        {items.length > 0 ? (
          <div className="rounded-card bg-background">
            <Table label="收款节点列表">
              <thead>
                <TableRow>
                  <TableHead>项目</TableHead>
                  <TableHead>客户</TableHead>
                  <TableHead>节点</TableHead>
                  <TableHead numeric>应收</TableHead>
                  <TableHead numeric>未收</TableHead>
                  <TableHead>应收日期</TableHead>
                  <TableHead>项目状态</TableHead>
                </TableRow>
              </thead>
              <tbody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="min-w-48 whitespace-normal">
                      <Link
                        href={adminProjectFinanceHref(item.projectId)}
                        className="inline-flex min-h-11 items-center font-medium text-link tabular-nums underline underline-offset-4"
                      >
                        {item.projectNumber}
                      </Link>
                      <span className="block text-heading">{item.projectName}</span>
                    </TableCell>
                    <TableCell className="min-w-32 whitespace-normal">{item.recipient}</TableCell>
                    <TableCell>{item.name}</TableCell>
                    <TableCell numeric>
                      <Money fen={item.amount} />
                    </TableCell>
                    <TableCell numeric>
                      <Money fen={item.outstanding} />
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {item.dueOn ?? "未定"}
                      {item.isOverdue ? (
                        <Badge tone="danger" className="mt-1 flex w-fit">
                          已逾期
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <StatusBadge kind="project" state={item.projectStatus} />
                    </TableCell>
                  </TableRow>
                ))}
              </tbody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={Wallet}
            title={q ? "没有符合条件的收款节点" : `没有${states[state]}的收款节点`}
            description={q ? "换个条件，或清除条件查看全部。" : "登记合同后，收款节点会出现在这里。"}
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination page={query.page} pageCount={pageCount} hrefFor={(page) => hrefFor({ state, page })} />
      </div>
    </>
  );
}
