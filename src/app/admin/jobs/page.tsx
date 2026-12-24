import type { Metadata } from "next";
import { CircleCheck, ListChecks } from "lucide-react";
import { z } from "zod";
import { DateTime } from "@/components/business/date-time";
import { EmptyState } from "@/components/business/empty-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { FilterLinks } from "@/components/ui/filter-links";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { jobs } from "@/config/jobs";
import { deliveryChannels, deliveryStatuses } from "@/config/notifications";
import { routes } from "@/config/routes";
import {
  listMailTroubles,
  listTroubledDeliveries,
  type DeliveryItem,
  type MailTrouble,
} from "@/modules/notification";
import { getJobOverview, jobListSchema, type JobOverview } from "@/modules/operation";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";
import { ResendDelivery, RetryJob } from "./job-actions";

export const metadata: Metadata = { title: "任务" };

const groups = { failed: "失败", waiting: "排队中", active: "执行中", completed: "已完成" } as const;
type Group = keyof typeof groups;

const querySchema = jobListSchema.extend({
  deliveryPage: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default async function JobsPage({ searchParams }: PageProps<"/admin/jobs">) {
  const actor = await requireStaff("content.manage");
  const query = querySchema.parse(await readSearchParams(searchParams));
  const [overview, deliveries, troubles] = await Promise.all([
    getJobOverview(actor, query),
    listTroubledDeliveries(actor, query.deliveryPage),
    listMailTroubles(actor),
  ]);
  const hrefFor = (group: Group, page?: number) => listHref(routes.adminJobs, { group, page });
  return (
    <>
      <h1 className="text-h1">任务</h1>
      <p className="mt-2">文件处理、通知发送等后台任务的运行情况。失败的任务会同时发到企业微信群。</p>
      <MailTroubles troubles={troubles} />
      <section aria-labelledby="jobs-title" className="mt-8">
        <h2 id="jobs-title" className="mb-4 text-h3">
          后台任务
        </h2>
        <FilterLinks
          label="按状态筛选"
          items={(Object.keys(groups) as Group[]).map((group) => ({
            label: groups[group],
            href: hrefFor(group),
            active: query.group === group,
            count: overview.counts[group],
          }))}
        />
        <div className="mt-4">
          <JobTable group={query.group} items={overview.items} />
        </div>
        <div className="mt-4">
          <Pagination
            page={query.page}
            pageCount={overview.pageCount}
            hrefFor={(page) => hrefFor(query.group, page)}
          />
        </div>
      </section>
      <section aria-labelledby="deliveries-title" className="mt-10">
        <h2 id="deliveries-title" className="text-h3">
          没有送达的通知
        </h2>
        <p className="mt-1 mb-4">站内通知不受影响。“结果不明”是指发送途中程序中断，对方可能已经收到。</p>
        <DeliveryTable items={deliveries.items} />
        <div className="mt-4">
          <Pagination
            page={query.deliveryPage}
            pageCount={deliveries.pageCount}
            hrefFor={(deliveryPage) =>
              listHref(routes.adminJobs, { group: query.group, deliveryPage })
            }
          />
        </div>
      </section>
    </>
  );
}

function MailTroubles({ troubles }: { troubles: MailTrouble[] }) {
  if (troubles.length === 0) return null;
  return (
    <Alert tone="warning" title="以下邮箱连续收不到邮件，请改用电话联系" className="mt-6">
      <ul>
        {troubles.map(({ recipient, failures }) => (
          <li key={recipient} className="break-all">
            {recipient}（连续失败 {failures} 次）
          </li>
        ))}
      </ul>
    </Alert>
  );
}

function JobTable({ group, items }: { group: Group; items: JobOverview["items"] }) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={group === "failed" ? CircleCheck : ListChecks}
        title={`没有${groups[group]}的任务`}
        description={
          group === "failed" ? "所有任务都正常完成了。" : "有新任务时会显示在这里，刷新页面查看最新情况。"
        }
      />
    );
  }
  return (
    <div className="rounded-card bg-background">
      <Table label={`${groups[group]}的任务`}>
        <thead>
          <TableRow>
            <TableHead>任务</TableHead>
            <TableHead numeric>已执行次数</TableHead>
            <TableHead>创建时间</TableHead>
            <TableHead>{group === "waiting" ? "最早执行时间" : "结束时间"}</TableHead>
            {group === "failed" || group === "waiting" ? <TableHead>失败原因</TableHead> : null}
            {group === "failed" ? <TableHead>操作</TableHead> : null}
          </TableRow>
        </thead>
        <tbody>
          {items.map((job) => {
            const time = group === "waiting" ? job.startAfter : job.finishedAt;
            return (
              <TableRow key={job.id}>
                <TableCell className="text-heading">{jobs[job.name].label}</TableCell>
                <TableCell numeric>{job.attempts}</TableCell>
                <TableCell>
                  <DateTime value={job.createdAt} />
                </TableCell>
                <TableCell>{time ? <DateTime value={time} /> : "尚未结束"}</TableCell>
                {group === "failed" || group === "waiting" ? (
                  <TableCell className="min-w-60 break-all whitespace-normal">
                    {job.error ?? "无"}
                  </TableCell>
                ) : null}
                {group === "failed" ? (
                  <TableCell>
                    <RetryJob id={job.id} label={jobs[job.name].label} />
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}

function DeliveryTable({ items }: { items: DeliveryItem[] }) {
  if (items.length === 0) {
    return (
      <EmptyState icon={CircleCheck} title="通知都已送达" description="发送失败的通知会显示在这里。" />
    );
  }
  return (
    <div className="rounded-card bg-background">
      <Table label="投递列表">
        <thead>
          <TableRow>
            <TableHead>通知</TableHead>
            <TableHead>发给</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>原因</TableHead>
            <TableHead>时间</TableHead>
            <TableHead>操作</TableHead>
          </TableRow>
        </thead>
        <tbody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="min-w-44 whitespace-normal text-heading">{item.title}</TableCell>
              <TableCell className="min-w-44 break-all whitespace-normal">
                {deliveryChannels[item.channel]}
                {item.channel === "email" ? <p>{item.recipient}</p> : null}
              </TableCell>
              <TableCell>
                <Badge tone={item.status === "failed" ? "danger" : "warning"}>
                  {deliveryStatuses[item.status]}
                </Badge>
              </TableCell>
              <TableCell className="min-w-40 break-all whitespace-normal">
                {item.errorReason ?? "发送途中程序中断"}
              </TableCell>
              <TableCell>
                <DateTime value={item.createdAt} />
              </TableCell>
              <TableCell>
                <ResendDelivery
                  id={item.id}
                  label={item.title}
                  uncertain={item.status === "uncertain"}
                />
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
