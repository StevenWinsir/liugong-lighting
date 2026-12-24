import { StatusBadge } from "@/components/business/status-badge";
import { Money } from "@/components/business/money";
import { portalQuoteHref } from "@/config/routes";
import type { MyQuoteRow } from "@/modules/quote";
import { LinkCard } from "./link-card";

/** 客户自己的报价，概览和“报价”共用。 */
export function QuoteCards({ label, items }: { label: string; items: readonly MyQuoteRow[] }) {
  return (
    <ul aria-label={label} className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <LinkCard
            href={portalQuoteHref(item.id)}
            title={item.title}
            badge={<StatusBadge kind="quote" state={item.status} />}
          >
            <span className="mt-1 block">
              总额 <Money fen={item.total} className="font-medium" />
              {item.isAnswerable ? `，请在 ${item.validUntil} 前答复` : ""}
            </span>
            <span className="mt-1 block text-sm text-muted tabular-nums">
              {item.number} 第 {item.versionNumber} 版
            </span>
          </LinkCard>
        </li>
      ))}
    </ul>
  );
}
