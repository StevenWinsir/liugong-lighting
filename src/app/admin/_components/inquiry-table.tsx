import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { StatusBadge } from "@/components/business/status-badge";
import { Badge } from "@/components/ui/badge";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { buildingTypes, serviceTypes } from "@/config/business";
import { adminInquiryHref } from "@/config/routes";
import type { InquiryRow } from "@/modules/inquiry";

/** 询单表格，后台列表、工作台和客户档案共用。 */
export function InquiryTable({ label, items }: { label: string; items: readonly InquiryRow[] }) {
  return (
    <div className="rounded-card bg-background">
      <Table label={label}>
        <thead>
          <TableRow>
            <TableHead>编号</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>客户与项目</TableHead>
            <TableHead>所需服务</TableHead>
            <TableHead>负责人</TableHead>
            <TableHead>下次跟进</TableHead>
            <TableHead>提交时间</TableHead>
          </TableRow>
        </thead>
        <tbody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <Link
                  href={adminInquiryHref(item.id)}
                  className="inline-flex min-h-11 items-center font-medium text-link tabular-nums underline underline-offset-4"
                >
                  {item.number}
                </Link>
              </TableCell>
              <TableCell>
                <StatusBadge kind="inquiry" state={item.status} />
              </TableCell>
              <TableCell className="min-w-40 whitespace-normal">
                <span className="text-heading">
                  {[item.contactName, item.projectName].filter(Boolean).join(" · ")}
                </span>
                <span className="block">
                  {item.city} · {buildingTypes[item.buildingType]}
                </span>
              </TableCell>
              <TableCell className="min-w-32 whitespace-normal">
                {item.services.map((service) => serviceTypes[service]).join("、")}
              </TableCell>
              <TableCell>{item.assignee ?? "未分派"}</TableCell>
              <TableCell className="tabular-nums">
                {item.nextFollowUpOn ?? "—"}
                {item.isDue ? (
                  <Badge tone="warning" className="mt-1 flex w-fit">
                    该跟进了
                  </Badge>
                ) : null}
              </TableCell>
              <TableCell>
                <DateTime value={item.createdAt} />
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
