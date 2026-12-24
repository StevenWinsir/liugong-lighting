import { FolderKanban, Search } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { StatusBadge } from "@/components/business/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FilterLinks } from "@/components/ui/filter-links";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { adminProjectHref, routes } from "@/config/routes";
import { projectWorkflow } from "@/config/workflow";
import { can } from "@/modules/identity";
import { listProjects, projectListSchema, type ProjectStatus } from "@/modules/project";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";

export const metadata: Metadata = { title: "项目" };

export default async function ProjectsPage({ searchParams }: PageProps<"/admin/projects">) {
  const actor = await requireStaff("project.view");
  const query = projectListSchema.parse(await readSearchParams(searchParams));
  const { items, counts, total, pageCount } = await listProjects(actor, query);
  const { status, q } = query;
  const hrefFor = (target: { status?: ProjectStatus; page?: number }) =>
    listHref(routes.adminProjects, { q, ...target });
  const statuses = Object.entries(projectWorkflow) as [ProjectStatus, { label: string }][];
  const filtered = Boolean(status || q);
  return (
    <>
      <h1 className="text-h1">项目</h1>
      <p className="mt-2">
        客户接受报价后自动建立。
        {can(actor, "project.manage") ? null : "这里只有您负责或参与的项目。"}
      </p>
      <Form
        key={q}
        action={routes.adminProjects}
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
            placeholder="项目编号、名称"
            className="mt-1"
          />
        </label>
        <Button type="submit" variant="secondary">
          <Search aria-hidden className="size-5" />
          筛选
        </Button>
        {filtered ? (
          <Button asChild variant="ghost">
            <Link href={routes.adminProjects}>清除条件</Link>
          </Button>
        ) : null}
      </Form>
      <div className="mt-5">
        <FilterLinks
          label="按状态筛选"
          items={[
            { label: "全部", href: hrefFor({}), active: !status, count: total },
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
            <Table label="项目列表">
              <thead>
                <TableRow>
                  <TableHead>编号</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>项目</TableHead>
                  <TableHead>负责人</TableHead>
                  <TableHead>成果</TableHead>
                  <TableHead>计划交付</TableHead>
                </TableRow>
              </thead>
              <tbody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Link
                        href={adminProjectHref(item.id)}
                        className="inline-flex min-h-11 items-center font-medium text-link tabular-nums underline underline-offset-4"
                      >
                        {item.number}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge kind="project" state={item.status} />
                    </TableCell>
                    <TableCell className="min-w-40 whitespace-normal text-heading">
                      {item.name}
                    </TableCell>
                    <TableCell>{item.manager ?? "未指定"}</TableCell>
                    <TableCell className="tabular-nums">
                      已确认 {item.approvedTotal}/{item.deliverableTotal}
                      {item.inReviewTotal > 0 ? (
                        <span className="block">待客户审核 {item.inReviewTotal}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {item.plannedDeliveryOn ?? "—"}
                      {item.isOverdue ? (
                        <Badge tone="danger" className="mt-1 flex w-fit">
                          已超期
                        </Badge>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </tbody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={FolderKanban}
            title={filtered ? "没有符合条件的项目" : "还没有项目"}
            description={
              filtered
                ? "换个条件，或清除条件查看全部。"
                : "客户接受报价后，项目会自动出现在这里。"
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
