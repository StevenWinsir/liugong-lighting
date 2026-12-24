import { StatusBadge } from "@/components/business/status-badge";
import { portalDeliverableHref, portalProjectHref } from "@/config/routes";
import type { AwaitingReview, MyProjectRow } from "@/modules/project";
import { LinkCard } from "./link-card";

/** 客户自己的项目，概览和“项目”共用。 */
export function ProjectCards({ label, items }: { label: string; items: readonly MyProjectRow[] }) {
  return (
    <ul aria-label={label} className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <LinkCard
            href={portalProjectHref(item.id)}
            title={item.name}
            badge={<StatusBadge kind="project" state={item.status} />}
          >
            <span className="mt-1 block text-sm tabular-nums">
              {item.deliverableTotal > 0
                ? `成果已确认 ${item.approvedTotal}/${item.deliverableTotal}`
                : "成果还在安排"}
              {item.inReviewTotal > 0 ? `，${item.inReviewTotal} 项等您审核` : ""}
            </span>
            <span className="mt-1 block text-sm text-muted tabular-nums">
              {item.number}
              {item.plannedDeliveryOn ? ` · 计划 ${item.plannedDeliveryOn} 交付` : ""}
            </span>
          </LinkCard>
        </li>
      ))}
    </ul>
  );
}

/** 等客户审核的成果。 */
export function ReviewCards({ items }: { items: readonly AwaitingReview[] }) {
  return (
    <ul aria-label="等您审核的成果" className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <LinkCard
            href={portalDeliverableHref(item.projectId, item.id)}
            title={item.name}
            badge={<StatusBadge kind="deliverable" state={item.status} />}
          >
            <span className="mt-1 block text-sm">
              {item.projectName} · 第 {item.submittedVersion} 版
            </span>
          </LinkCard>
        </li>
      ))}
    </ul>
  );
}
