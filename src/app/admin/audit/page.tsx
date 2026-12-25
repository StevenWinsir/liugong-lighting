import { Search, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { EmptyState } from "@/components/business/empty-state";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { routes } from "@/config/routes";
import { auditObjectLabels } from "@/modules/audit";
import { auditListSchema, listAuditLogs, type AuditItem } from "@/modules/operation";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";

export const metadata: Metadata = { title: "审计" };

const control =
  "mt-1 block min-h-11 w-full rounded-control border border-control bg-background px-3 text-base text-heading";

/** 审计日志（handoff 12.2）：谁在什么时候对什么做了什么。只能看，不能改。 */
export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  const actor = await requireStaff("audit.view");
  const query = auditListSchema.parse(await readSearchParams(searchParams));
  const { items, total, pageCount } = await listAuditLogs(actor, query);
  const { type, object, actor: by, from, to } = query;
  const filters = { type, object, actor: by, from, to };
  const filtered = Object.values(filters).some(Boolean);
  const hrefFor = (extra: Record<string, string | number | undefined>) =>
    listHref(routes.adminAudit, { ...filters, ...extra });
  return (
    <>
      <h1 className="text-h1">审计</h1>
      <p className="mt-2">
        重要操作的记录，由系统自动写入，任何人都不能修改或删除。内容里的手机号和邮箱已遮盖。
      </p>
      <Form
        key={JSON.stringify(filters)}
        action={routes.adminAudit}
        role="search"
        className="mt-6 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]"
      >
        {object ? <input type="hidden" name="object" value={object} /> : null}
        {by ? <input type="hidden" name="actor" value={by} /> : null}
        <label className="text-sm font-medium text-heading">
          对象
          <select name="type" defaultValue={type ?? ""} className={control}>
            <option value="">全部</option>
            {Object.entries(auditObjectLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-heading">
          开始日期
          <DateInput name="from" defaultValue={from} className="mt-1" />
        </label>
        <label className="text-sm font-medium text-heading">
          结束日期
          <DateInput name="to" defaultValue={to} className="mt-1" />
        </label>
        <div className="flex gap-3">
          <Button type="submit" variant="secondary">
            <Search aria-hidden className="size-5" />
            筛选
          </Button>
          {filtered ? (
            <Button asChild variant="ghost">
              <Link href={routes.adminAudit}>清除条件</Link>
            </Button>
          ) : null}
        </div>
      </Form>
      {object || by ? (
        <p className="mt-4">只显示{object ? "同一个对象" : "同一个人"}的记录。</p>
      ) : null}
      <p className="mt-4 text-sm tabular-nums">共 {total} 条</p>
      <div className="mt-2">
        {items.length > 0 ? (
          <div className="rounded-card bg-background">
            <Table label="审计日志">
              <thead>
                <TableRow>
                  <TableHead>时间</TableHead>
                  <TableHead>操作人</TableHead>
                  <TableHead>操作</TableHead>
                  <TableHead>对象</TableHead>
                  <TableHead>内容</TableHead>
                  <TableHead>来源 IP</TableHead>
                </TableRow>
              </thead>
              <tbody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="tabular-nums">
                      <DateTime value={item.createdAt} />
                    </TableCell>
                    <TableCell>
                      {item.actorId ? (
                        <FilterLink href={hrefFor({ actor: item.actorId, object: undefined })}>
                          {item.actorName ?? "已注销的客户"}
                        </FilterLink>
                      ) : (
                        "系统"
                      )}
                    </TableCell>
                    <TableCell className="text-heading">{item.actionLabel}</TableCell>
                    <TableCell>
                      {item.objectId ? (
                        <FilterLink href={hrefFor({ object: item.objectId, actor: undefined })}>
                          {item.objectLabel}
                          <span className="sr-only">（{item.objectId.slice(0, 8)}）的全部记录</span>
                        </FilterLink>
                      ) : (
                        item.objectLabel
                      )}
                    </TableCell>
                    <TableCell className="min-w-56 whitespace-normal">
                      <Changes item={item} />
                    </TableCell>
                    <TableCell className="tabular-nums">{item.ip ?? "无"}</TableCell>
                  </TableRow>
                ))}
              </tbody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={ShieldCheck}
            title={filtered ? "没有符合条件的记录" : "还没有记录"}
            description={filtered ? "换个条件，或清除条件查看全部。" : "有重要操作时会自动记在这里。"}
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination page={query.page} pageCount={pageCount} hrefFor={(page) => hrefFor({ page })} />
      </div>
    </>
  );
}

const FilterLink = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="inline-flex min-h-11 items-center text-link underline underline-offset-4">
    {children}
  </Link>
);

function Changes({ item }: { item: AuditItem }) {
  if (!item.changes) return <>无</>;
  const text = JSON.stringify(item.changes, null, 2);
  return (
    <details>
      <summary className="min-h-11 cursor-pointer content-center text-link">查看</summary>
      <pre className="pb-2 font-mono text-sm break-all whitespace-pre-wrap">{text}</pre>
    </details>
  );
}
