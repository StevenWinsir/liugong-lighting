import { DateTime } from "@/components/business/date-time";
import { Money } from "@/components/business/money";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { formatDecimal } from "@/modules/quote/client";
import { FactList } from "./inquiry-facts";

type Quote = {
  title: string;
  recipient: string;
  items: ReadonlyArray<{
    name: string;
    description: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    amount: number;
  }>;
  subtotal: number;
  discount: number;
  taxRate: number | null;
  tax: number;
  total: number;
  paymentMilestones: ReadonlyArray<{ name: string; percent: number; amount: number }>;
  includedRevisions: number;
  validDays: number;
  validUntil: string | null;
  sentAt: Date | null;
  schedule: string;
  notes: string;
};

/** 报价的全部内容，客户门户和后台共用。金额都来自服务端，页面不计算。 */
export function QuoteContent({ quote }: { quote: Quote }) {
  const { items, discount, taxRate } = quote;
  return (
    <div className="grid grid-cols-1 gap-6">
      <FactList
        facts={[
          ["项目名称", quote.title],
          ["客户", quote.recipient],
          ["发送时间", quote.sentAt ? <DateTime key="sent" value={quote.sentAt} /> : "还没有发送"],
          [
            "有效期",
            quote.validUntil
              ? `到 ${quote.validUntil}，共 ${quote.validDays} 天`
              : `发送后 ${quote.validDays} 天`,
          ],
        ]}
      />
      <Table label="报价明细">
        <thead>
          <TableRow>
            <TableHead>名称</TableHead>
            <TableHead numeric className="max-sm:hidden">
              数量
            </TableHead>
            <TableHead numeric className="max-sm:hidden">
              单价
            </TableHead>
            <TableHead numeric>金额</TableHead>
          </TableRow>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <TableRow key={index} className="align-top">
              <TableCell className="whitespace-normal sm:min-w-48">
                <span className="font-medium text-heading">{item.name}</span>
                {/* 手机上放不下四列，数量和单价写在名称下面，金额不用横向滚动就能看到 */}
                <span className="block tabular-nums sm:hidden">
                  {formatDecimal(item.quantity, 2)} {item.unit} × <Money fen={item.unitPrice} />
                </span>
                {item.description ? (
                  <span className="mt-1 block break-words whitespace-pre-line">
                    {item.description}
                  </span>
                ) : null}
              </TableCell>
              <TableCell numeric className="max-sm:hidden">
                {formatDecimal(item.quantity, 2)} {item.unit}
              </TableCell>
              <TableCell numeric className="max-sm:hidden">
                <Money fen={item.unitPrice} />
              </TableCell>
              <TableCell numeric>
                <Money fen={item.amount} />
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
      <dl aria-label="合计" className="ml-auto grid w-full max-w-sm gap-2">
        <Line label="小计" fen={quote.subtotal} />
        {discount > 0 ? <Line label="优惠" fen={-discount} /> : null}
        <Line
          label={
            taxRate === null
              ? "税额（税率未填写）"
              : taxRate === 0
                ? "税额（不含税）"
                : `税额（${formatDecimal(taxRate, 2)}%）`
          }
          fen={quote.tax}
        />
        <div className="flex items-baseline justify-between gap-4 border-t border-border pt-2">
          <dt className="font-medium text-heading">总额</dt>
          <dd>
            <Money fen={quote.total} className="text-h3 font-semibold" />
          </dd>
        </div>
      </dl>
      <div className="grid gap-6 border-t border-border pt-6 md:grid-cols-2">
        <PaymentList milestones={quote.paymentMilestones} />
        <dl className="grid content-start gap-4">
          <Paragraph label="包含的修改次数" text={`每项成果 ${quote.includedRevisions} 次`} />
          <Paragraph label="时间安排" text={quote.schedule || "未填写"} />
          {quote.notes ? <Paragraph label="说明" text={quote.notes} /> : null}
        </dl>
      </div>
    </div>
  );
}

function Line({ label, fen }: { label: string; fen: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt>{label}</dt>
      <dd>
        <Money fen={fen} />
      </dd>
    </div>
  );
}

function Paragraph({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <dt className="text-sm">{label}</dt>
      <dd className="mt-1 break-words whitespace-pre-line text-heading">{text}</dd>
    </div>
  );
}

/** 付款节点，报价详情和接受前的确认共用。 */
export function PaymentList({ milestones }: { milestones: Quote["paymentMilestones"] }) {
  return (
    <div>
      <p className="text-sm">付款节点</p>
      <ul aria-label="付款节点" className="mt-1 divide-y divide-border">
        {milestones.map(({ name, percent, amount }, index) => (
          <li key={index} className="flex items-baseline justify-between gap-4 py-2">
            <span className="text-heading">
              {name} <span className="text-sm text-body tabular-nums">{percent}%</span>
            </span>
            <Money fen={amount} />
          </li>
        ))}
      </ul>
    </div>
  );
}
