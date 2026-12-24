import { DateTime } from "@/components/business/date-time";
import { StatusBadge } from "@/components/business/status-badge";
import { buildingTypes, serviceTypes } from "@/config/business";
import { portalInquiryHref } from "@/config/routes";
import type { MyInquiryRow } from "@/modules/inquiry";
import { LinkCard } from "./link-card";

/** 客户自己的需求，概览和“我的需求”共用。整张卡片可点。 */
export function InquiryCards({ label, items }: { label: string; items: readonly MyInquiryRow[] }) {
  return (
    <ul aria-label={label} className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <LinkCard
            href={portalInquiryHref(item.id)}
            title={item.projectName || `${item.city}${buildingTypes[item.buildingType]}项目`}
            badge={<StatusBadge kind="inquiry" state={item.status} />}
          >
            <span className="mt-1 block text-sm">
              {item.services.map((service) => serviceTypes[service]).join("、")}
            </span>
            <span className="mt-1 block text-sm text-muted tabular-nums">
              {item.number} · <DateTime value={item.createdAt} />
            </span>
          </LinkCard>
        </li>
      ))}
    </ul>
  );
}
