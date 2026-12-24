import { Images, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { buildingTypes, workTypes } from "@/config/business";
import { adminWorkHref, routes } from "@/config/routes";
import { listManagedWorks, type ManagedWorkRow } from "@/modules/content";
import { requireStaff } from "../../_data/session";
import { ContentNav } from "./content-nav";

export const metadata: Metadata = { title: "作品" };

export default async function WorksPage() {
  const actor = await requireStaff("content.manage");
  const works = await listManagedWorks(actor);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1">内容</h1>
        <Button asChild>
          <Link href={routes.adminWorkNew}>
            <Plus aria-hidden className="size-5" />
            新增作品
          </Link>
        </Button>
      </div>
      <div className="mt-5">
        <ContentNav current={routes.adminContent} />
      </div>
      <p className="mt-5 max-w-prose">
        官网按下面的顺序展示：真实项目在前，其余按“排序”从小到大。标为精选的设计作品会出现在首页。
      </p>
      <div className="mt-4">
        {works.length > 0 ? (
          <WorkTable items={works} />
        ) : (
          <EmptyState
            icon={Images}
            title="还没有作品"
            description="新增作品后，补齐图片、评分和授权，就可以发布到官网。"
          />
        )}
      </div>
    </>
  );
}

function WorkTable({ items }: { items: readonly ManagedWorkRow[] }) {
  return (
    <div className="rounded-card bg-background">
      <Table label="作品列表">
        <thead>
          <TableRow>
            <TableHead>作品</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>类型</TableHead>
            <TableHead numeric>排序</TableHead>
            <TableHead>还差什么</TableHead>
          </TableRow>
        </thead>
        <tbody>
          {items.map((work) => (
            <TableRow key={work.id}>
              <TableCell>
                <Link
                  href={adminWorkHref(work.id)}
                  className="inline-flex min-h-11 items-center font-medium text-link underline underline-offset-4"
                >
                  {work.title}
                </Link>
              </TableCell>
              <TableCell>
                <div className="flex gap-2">
                  <WorkStatus work={work} />
                  {work.isFeatured ? <Badge tone="info">精选</Badge> : null}
                </div>
              </TableCell>
              <TableCell>
                {workTypes[work.type]} · {buildingTypes[work.buildingType]}
              </TableCell>
              <TableCell numeric>{work.sortOrder}</TableCell>
              <TableCell className="min-w-60 whitespace-normal">
                {work.problems.join("；") || "—"}
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

/** 授权到期后网站会自动停止公开，这时“已发布”并不等于能看到。 */
function WorkStatus({ work }: { work: ManagedWorkRow }) {
  if (!work.isPublished) return <Badge>未发布</Badge>;
  if (work.problems.length > 0) return <Badge tone="danger">已停止公开</Badge>;
  return <Badge tone="success">已发布</Badge>;
}
