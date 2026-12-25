import Link from "next/link";
import { DownloadLink } from "@/components/business/download-link";
import { Money } from "@/components/business/money";
import { StatusBadge } from "@/components/business/status-badge";
import { Badge } from "@/components/ui/badge";
import { fileHref, routes } from "@/config/routes";
import type { MyProjectFinance } from "@/modules/finance";
import { FileLines } from "../../../_components/file-lines";
import { FactList } from "../../../_components/inquiry-facts";
import { Panel } from "../../../_components/panel";

/** 客户看自己项目的合同、付款进度和发票（R8-01 至 R8-03）。 */
export function FinancePanel({ finance }: { finance: MyProjectFinance }) {
  const { number, signedOn, amount, received, outstanding, scans, plans, records, invoices } = finance;
  return (
    <Panel title="合同与付款" action={outstanding === 0 ? <Badge tone="success">款项已结清</Badge> : null}>
      <FactList
        facts={[
          ["合同编号", number],
          ["签署日期", signedOn ?? "待签署"],
          ["合同金额", <Money key="amount" fen={amount} />],
          ["已付", <Money key="received" fen={received} />],
          ["待付", <Money key="outstanding" fen={outstanding} />],
        ]}
      />
      <Section title="付款节点">
        <ul aria-label="付款节点" className="divide-y divide-border">
          {plans.map((plan) => (
            <li key={plan.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
              <div className="min-w-0 grow basis-52">
                <p className="text-heading">
                  {plan.name} <Money fen={plan.amount} />
                </p>
                <p className="text-sm tabular-nums">
                  {[plan.condition, plan.dueOn && `应付日期 ${plan.dueOn}`].filter(Boolean).join(" · ") || "日期待定"}
                </p>
              </div>
              {plan.outstanding <= 0 ? (
                <Badge tone="success">已付清</Badge>
              ) : plan.received > 0 ? (
                <Badge tone="warning">
                  还需付 <Money fen={plan.outstanding} />
                </Badge>
              ) : plan.isOverdue ? (
                <Badge tone="danger">已到期</Badge>
              ) : (
                <Badge>待付</Badge>
              )}
            </li>
          ))}
        </ul>
      </Section>
      {records.length > 0 ? (
        <Section title="到账记录">
          <ul aria-label="到账记录" className="grid gap-1">
            {records.map((record) => (
              <li key={record.id} className="tabular-nums">
                {record.receivedOn} {record.isReversal ? "登记有误，已冲销" : record.planName}{" "}
                <Money fen={record.amount} />
                {record.isReversed ? <span className="text-sm">（已冲销）</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {scans.length > 0 ? (
        <Section title="合同扫描件">
          <FileLines label="合同扫描件" items={scans} />
        </Section>
      ) : null}
      <Section title="发票">
        {invoices.length > 0 ? (
          <ul aria-label="发票" className="divide-y divide-border">
            {invoices.map((invoice) => (
              <li key={invoice.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <div className="min-w-0 grow basis-52">
                  <p className="text-heading">
                    {invoice.title} <Money fen={invoice.amount} />
                  </p>
                  {invoice.number ? (
                    <p className="text-sm tabular-nums">
                      发票号码 {invoice.number} · {invoice.issuedOn}
                    </p>
                  ) : null}
                </div>
                <StatusBadge kind="invoice" state={invoice.status} />
                {invoice.file ? (
                  <DownloadLink href={fileHref.download(invoice.file.fileId)} name={invoice.file.name} />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p>
            还没有开票。需要发票时，请先在
            <Link href={routes.portalAccount} className="text-link underline underline-offset-4">
              账户
            </Link>
            页填写开票信息，再告诉我们。
          </p>
        )}
      </Section>
    </Panel>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 border-t border-border pt-4">
      <h3 className="mb-2 font-medium text-heading">{title}</h3>
      {children}
    </section>
  );
}
