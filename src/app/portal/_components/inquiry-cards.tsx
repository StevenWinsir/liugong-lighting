import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { StatusBadge } from "@/components/business/status-badge";
import { buildingTypes, serviceTypes } from "@/config/business";
import { portalInquiryHref } from "@/config/routes";
import type { MyInquiryRow } from "@/modules/inquiry";

/** 客户自己的需求，概览和“我的需求”共用。整张卡片可点。 */
export function InquiryCards({ label, items }: { label: string; items: readonly MyInquiryRow[] }) {
  return (
    <ul aria-label={label} className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            href={portalInquiryHref(item.id)}
            className="flex items-center gap-4 rounded-card border border-border bg-background p-4 transition-colors hover:border-control md:p-5"
          >
            <span className="min-w-0 grow">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium text-heading">
                  {item.projectName || `${item.city}${buildingTypes[item.buildingType]}项目`}
                </span>
                <StatusBadge kind="inquiry" state={item.status} />
              </span>
              <span className="mt-1 block text-sm">
                {item.services.map((service) => serviceTypes[service]).join("、")}
              </span>
              <span className="mt-1 block text-sm text-muted tabular-nums">
                {item.number} · <DateTime value={item.createdAt} />
              </span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
