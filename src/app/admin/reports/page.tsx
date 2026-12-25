import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Money } from "@/components/business/money";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { DateInput } from "@/components/ui/input";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { dashboardLimits, exportLimits } from "@/config/limits";
import { formatFen } from "@/config/money";
import { exportHref, routes } from "@/config/routes";
import {
  conversionOf,
  definitions,
  exportKinds,
  getDashboard,
  monthSchema,
  type ExportKind,
  type MonthRow,
} from "@/modules/dashboard";
import { Panel } from "../../_components/panel";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireStaff } from "../../_data/session";
import { MonthChart } from "./month-chart";

export const metadata: Metadata = { title: "看板" };

const percent = (value: number | null) => (value === null ? "无" : `${(value * 100).toFixed(1)}%`);
/** 坐标轴用的短写法：12 万元写成 12万 */
const compactYuan = (fen: number) => {
  const yuan = fen / 100;
  return yuan >= 10_000 ? `${Number((yuan / 10_000).toFixed(1))}万` : yuan.toLocaleString("zh-CN");
};
const labelOf = (month: string) => `${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月`;
const shift = (month: string, offset: number) => {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
};
const hrefFor = (month: string) => listHref(routes.adminReports, { month });

/** 经营看板（R8-05）：上面是现在的情况，下面按月查看，口径写在页面上。 */
export default async function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  const actor = await requireStaff("finance.manage");
  const requested = monthSchema.parse((await readSearchParams(searchParams)).month);
  const { month, thisMonth, months, current, projects, receivables } = await getDashboard(actor, requested);
  const active = projects.pending + projects.inProgress + projects.paused;
  const points = (key: keyof Omit<MonthRow, "month">, format: (value: number) => string) =>
    months.map((row) => ({ month: row.month, value: row[key], text: format(row[key]), href: hrefFor(row.month) }));
  return (
    <>
      <h1 className="text-h1">看板</h1>
      <p className="mt-2">询单、报价、项目和收款的整体情况。每个数字怎么算，写在页面下方。</p>

      <Section title="现在">
        <Figures>
          <Figure
            label="在建项目"
            note={`待启动 ${projects.pending}，进行中 ${projects.inProgress}，已暂停 ${projects.paused}；另有 ${projects.delivered} 个已交付待完结`}
          >
            {active}
          </Figure>
          <Figure label="应收未收" note={`合同总额 ${formatFen(receivables.contracted)}`}>
            <Money fen={receivables.outstanding} />
          </Figure>
          <Figure
            label="其中已逾期"
            note={receivables.overdueCount > 0 ? `${receivables.overdueCount} 个收款节点` : "没有逾期的节点"}
          >
            <Money fen={receivables.overdue} className={receivables.overdue > 0 ? "text-danger" : undefined} />
          </Figure>
          <Figure label="没有登记合同的项目" note="款项没有计入应收">
            {receivables.missingContracts}
          </Figure>
        </Figures>
      </Section>

      <Section
        title={labelOf(month)}
        action={
          <nav aria-label="切换月份" className="flex gap-2">
            <Button asChild variant="secondary">
              <Link href={hrefFor(shift(month, -1))} scroll={false}>
                <ChevronLeft aria-hidden className="size-5" />
                上个月
              </Link>
            </Button>
            {month < thisMonth ? (
              <Button asChild variant="secondary">
                <Link href={hrefFor(shift(month, 1))} scroll={false}>
                  下个月
                  <ChevronRight aria-hidden className="size-5" />
                </Link>
              </Button>
            ) : null}
          </nav>
        }
      >
        <Figures>
          <Figure label="询单数" note={`有效询单 ${current.valid}`}>
            {current.inquiries}
          </Figure>
          <Figure label="转化率" note={`已成交 ${current.won}`}>
            {percent(conversionOf(current))}
          </Figure>
          <Figure label="发出报价" note={`成交金额 ${formatFen(current.accepted)}`}>
            <Money fen={current.quoted} />
          </Figure>
          <Figure label="实收" note={`新项目 ${current.newProjects} 个`}>
            <Money fen={current.received} />
          </Figure>
        </Figures>
      </Section>

      <Section title={`截至 ${labelOf(month)}的 ${dashboardLimits.months} 个月`}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <MonthChart
            title="询单数（条）"
            points={points("inquiries", (value) => `${value} 条`)}
            selected={month}
            formatTick={(value) => (Number.isInteger(value) ? String(value) : "")}
          />
          <MonthChart title="发出报价（元）" points={points("quoted", formatFen)} selected={month} formatTick={compactYuan} />
          <MonthChart title="实收（元）" points={points("received", formatFen)} selected={month} formatTick={compactYuan} />
        </div>
        <div className="mt-4 rounded-card bg-background">
          <Table label="每月数据">
            <thead>
              <TableRow>
                <TableHead>月份</TableHead>
                {["询单数", "有效询单", "已成交", "转化率", "发出报价", "成交金额", "新项目", "实收"].map((title) => (
                  <TableHead key={title} numeric>
                    {title}
                  </TableHead>
                ))}
              </TableRow>
            </thead>
            <tbody>
              {months.toReversed().map((row) => (
                <TableRow key={row.month}>
                  <TableCell className="text-heading tabular-nums">{row.month}</TableCell>
                  <TableCell numeric>{row.inquiries}</TableCell>
                  <TableCell numeric>{row.valid}</TableCell>
                  <TableCell numeric>{row.won}</TableCell>
                  <TableCell numeric>{percent(conversionOf(row))}</TableCell>
                  <TableCell numeric>
                    <Money fen={row.quoted} />
                  </TableCell>
                  <TableCell numeric>
                    <Money fen={row.accepted} />
                  </TableCell>
                  <TableCell numeric>{row.newProjects}</TableCell>
                  <TableCell numeric>
                    <Money fen={row.received} />
                  </TableCell>
                </TableRow>
              ))}
            </tbody>
          </Table>
        </div>
      </Section>

      <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="统计口径">
          <dl className="grid gap-3">
            {definitions.map(([term, text]) => (
              <div key={term}>
                <dt className="font-medium text-heading">{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel title="导出 Excel">
          <p>
            询单和项目按提交、建立的日期筛选，收款按到账日期筛选，不填日期就是全部。一次最多{" "}
            {exportLimits.maxRows.toLocaleString("zh-CN")} 行。
          </p>
          <form method="get" className="mt-4 grid gap-4">
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <Field label="开始日期">{(control) => <DateInput {...control} name="from" />}</Field>
              <Field label="结束日期">{(control) => <DateInput {...control} name="to" />}</Field>
            </div>
            <div className="flex flex-wrap gap-3">
              {(Object.entries(exportKinds) as [ExportKind, string][]).map(([kind, label]) => (
                <Button key={kind} type="submit" variant="secondary" formAction={exportHref(kind)}>
                  <Download aria-hidden className="size-5" />
                  导出{label}
                </Button>
              ))}
            </div>
          </form>
          <p className="mt-4 text-sm">
            文件里有客户的联系方式和收款金额，请妥善保管，用完删除。每次导出都会记入审计。
          </p>
        </Panel>
      </div>
    </>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-10">
      <div className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-3">
        <h2 className="text-h3">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const Figures = ({ children }: { children: ReactNode }) => (
  <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</dl>
);

function Figure({ label, note, children }: { label: string; note: string; children: ReactNode }) {
  return (
    <div className="rounded-card border border-border bg-background p-4">
      <dt className="text-sm">{label}</dt>
      <dd className="mt-1 text-h2 text-heading tabular-nums">{children}</dd>
      <dd className="mt-1 text-sm tabular-nums">{note}</dd>
    </div>
  );
}
