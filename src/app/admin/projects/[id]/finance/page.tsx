import type { Metadata } from "next";
import Link from "next/link";
import { DateTime } from "@/components/business/date-time";
import { DownloadLink } from "@/components/business/download-link";
import { Money } from "@/components/business/money";
import { StatusBadge } from "@/components/business/status-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { businessDefaults } from "@/config/business";
import { financeLimits } from "@/config/limits";
import { formatFen } from "@/config/money";
import { adminContractHref, adminProjectHref, fileHref, routes } from "@/config/routes";
import { getProjectFinance, type ProjectFinance } from "@/modules/finance";
import { getFinalAccess, type FinalAccess } from "@/modules/project";
import { businessDay } from "@/server/dates";
import { FileLines } from "../../../../_components/file-lines";
import { FactList } from "../../../../_components/inquiry-facts";
import { Panel } from "../../../../_components/panel";
import { orNotFound, pageId } from "../../../../_data/not-found";
import { requireStaff } from "../../../../_data/session";
import {
  CreateInvoice,
  IssueInvoice,
  RecordPayment,
  ReleaseFinals,
  RemoveScan,
  ReversePayment,
  RevokeRelease,
  VoidInvoice,
} from "./finance-actions";

export const metadata: Metadata = { title: "合同与收款" };

export default async function ProjectFinancePage({ params }: PageProps<"/admin/projects/[id]/finance">) {
  const actor = await requireStaff("finance.manage");
  const id = await pageId(params);
  const [finance, access] = await Promise.all([
    orNotFound(getProjectFinance(actor, id)),
    orNotFound(getFinalAccess(actor, id)),
  ]);
  const { project, contract, plans } = finance;
  const open = plans.filter(({ outstanding }) => outstanding > 0);
  const today = businessDay();
  const isEnded = project.status === "completed" || project.status === "terminated";
  return (
    <>
      <Breadcrumb
        items={[
          { label: "项目", href: routes.adminProjects },
          { label: project.number, href: adminProjectHref(id) },
          { label: "合同与收款" },
        ]}
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1">合同与收款</h1>
        <StatusBadge kind="project" state={project.status} />
      </div>
      <p className="mt-1">
        {project.name} · 客户 {project.recipient}。这一页只有管理员能看到。
      </p>
      {contract ? (
        <dl className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Amount label="合同金额" fen={contract.amount} />
          <Amount label="已收" fen={contract.received} />
          <Amount label="未收" fen={contract.outstanding} />
          <Amount label="其中已逾期" fen={contract.overdue} danger={contract.overdue > 0} />
        </dl>
      ) : (
        <Alert
          title="还没有登记合同"
          className="mt-6 max-w-3xl"
          action={
            <Button asChild>
              <Link href={adminContractHref(id)}>登记合同</Link>
            </Button>
          }
        >
          登记合同后才能登记收款和发票。金额和收款节点会按客户接受的报价（{formatFen(finance.draft.amount)}）带入。
        </Alert>
      )}
      <div className="mt-6 grid grid-cols-1 gap-6">
        {contract ? (
          <>
            <Panel
              title="收款计划"
              action={
                open.length > 0 ? (
                  <RecordPayment plans={open} payer={project.recipient} today={today} />
                ) : (
                  <Badge tone="success">款项已结清</Badge>
                )
              }
            >
              <Plans plans={plans} amount={contract.amount} />
            </Panel>
            <Panel title="收款记录">
              <Records records={finance.records} />
            </Panel>
            <Panel
              title="合同"
              action={
                isEnded ? null : (
                  <Button asChild variant="secondary">
                    <Link href={adminContractHref(id)}>修改合同和节点</Link>
                  </Button>
                )
              }
            >
              <FactList
                facts={[
                  ["合同编号", contract.number],
                  ["签署日期", contract.signedOn ?? "还没有填写"],
                ]}
              />
              <div className="mt-4 border-t border-border pt-4">
                <h3 className="text-sm">扫描件</h3>
                {contract.scans.length > 0 ? (
                  <FileLines
                    label="合同扫描件"
                    items={contract.scans}
                    actionFor={(fileId, name) => <RemoveScan projectId={id} fileId={fileId} name={name} />}
                  />
                ) : (
                  <p className="mt-1">还没有上传。</p>
                )}
              </div>
            </Panel>
            <Invoices projectId={id} finance={finance} today={today} />
          </>
        ) : null}
        <Panel title="正式版开放情况" action={<ReleaseAction projectId={id} status={project.status} access={access} />}>
          <Access status={project.status} access={access} />
        </Panel>
      </div>
    </>
  );
}

function Amount({ label, fen, danger = false }: { label: string; fen: number; danger?: boolean }) {
  return (
    <div className="rounded-card border border-border bg-background p-4">
      <dt className="text-sm">{label}</dt>
      <dd className="mt-1">
        <Money fen={fen} className={danger ? "text-h3 text-danger" : "text-h3"} />
      </dd>
    </div>
  );
}

function Plans({ plans, amount }: { plans: ProjectFinance["plans"]; amount: number }) {
  return (
    <Table label="收款节点明细">
      <thead>
        <TableRow>
          <TableHead>节点</TableHead>
          <TableHead numeric>比例</TableHead>
          <TableHead numeric>应收</TableHead>
          <TableHead numeric>已收</TableHead>
          <TableHead numeric>未收</TableHead>
          <TableHead>应收日期</TableHead>
          <TableHead>状态</TableHead>
        </TableRow>
      </thead>
      <tbody>
        {plans.map((plan) => (
          <TableRow key={plan.id}>
            <TableCell className="min-w-32 whitespace-normal">
              <span className="text-heading">{plan.name}</span>
              {plan.condition ? <span className="block text-sm">{plan.condition}</span> : null}
            </TableCell>
            <TableCell numeric>{((plan.amount / amount) * 100).toFixed(1)}%</TableCell>
            <TableCell numeric>
              <Money fen={plan.amount} />
            </TableCell>
            <TableCell numeric>
              <Money fen={plan.received} />
            </TableCell>
            <TableCell numeric>
              <Money fen={plan.outstanding} />
            </TableCell>
            <TableCell className="tabular-nums">{plan.dueOn ?? "未定"}</TableCell>
            <TableCell>
              <PlanBadge plan={plan} />
            </TableCell>
          </TableRow>
        ))}
      </tbody>
    </Table>
  );
}

function PlanBadge({ plan }: { plan: ProjectFinance["plans"][number] }) {
  if (plan.outstanding <= 0) return <Badge tone="success">已收齐</Badge>;
  if (plan.isOverdue) return <Badge tone="danger">已逾期</Badge>;
  return plan.received > 0 ? <Badge tone="warning">部分到账</Badge> : <Badge>待收</Badge>;
}

/** 冲销显示在原记录下方，历史一条不少（R8-T2）。 */
function Records({ records }: { records: ProjectFinance["records"] }) {
  if (records.length === 0) return <p>还没有登记过收款。</p>;
  return (
    <ul aria-label="收款记录" className="-my-3 divide-y divide-border">
      {records.map((record) => {
        const isReversal = record.reversesId !== null;
        const label = `${record.receivedOn} ${record.planName} ${formatFen(record.amount)}`;
        return (
          <li key={record.id} className="py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <div className="min-w-0 grow basis-60">
                <p className="text-heading tabular-nums">
                  {isReversal ? "冲销 " : ""}
                  {record.planName} <Money fen={record.amount} className="font-medium" />
                </p>
                <p className="text-sm tabular-nums">
                  {record.receivedOn} 到账 · {record.payer} · {record.recordedBy} 于{" "}
                  <DateTime value={record.createdAt} /> 登记
                </p>
                {record.note ? <p className="text-sm break-words whitespace-pre-line">{record.note}</p> : null}
              </div>
              {isReversal ? (
                <Badge>冲销记录</Badge>
              ) : record.isReversed ? (
                <Badge tone="danger">已冲销</Badge>
              ) : (
                <ReversePayment recordId={record.id} label={label} />
              )}
            </div>
            {record.vouchers.length > 0 ? <FileLines label={`${label} 的凭证`} items={record.vouchers} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function Invoices({ projectId, finance, today }: { projectId: string; finance: ProjectFinance; today: string }) {
  const { invoices, invoiceProfile, contract } = finance;
  const used = invoices.reduce((sum, item) => sum + (item.status === "voided" ? 0 : item.amount), 0);
  const rest = Math.max(0, (contract?.amount ?? 0) - used);
  return (
    <Panel
      title="发票"
      action={rest > 0 ? <CreateInvoice projectId={projectId} profile={invoiceProfile} rest={rest} /> : null}
    >
      {invoiceProfile ? (
        <FactList
          facts={[
            ["客户填写的抬头", invoiceProfile.title],
            ["税号", invoiceProfile.taxNumber],
            ["收票邮箱", invoiceProfile.email],
            ["联系电话", invoiceProfile.phone],
            ["收件地址", invoiceProfile.address],
          ]}
        />
      ) : (
        <p>客户还没有填写开票信息。客户可以在门户的“账户”页填写。</p>
      )}
      {invoices.length > 0 ? (
        <ul aria-label="发票列表" className="mt-4 divide-y divide-border border-t border-border">
          {invoices.map((invoice) => (
            <li key={invoice.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 grow basis-60">
                <p className="text-heading">
                  {invoice.title} <Money fen={invoice.amount} className="font-medium" />
                </p>
                <p className="text-sm tabular-nums">
                  税号 {invoice.taxNumber}
                  {invoice.number ? ` · 发票号码 ${invoice.number} · ${invoice.issuedOn} 开具` : ""}
                </p>
                {invoice.voidReason ? <p className="text-sm">作废原因：{invoice.voidReason}</p> : null}
              </div>
              <StatusBadge kind="invoice" state={invoice.status} />
              {invoice.fileId && invoice.fileName ? (
                <DownloadLink href={fileHref.download(invoice.fileId)} name={invoice.fileName} />
              ) : null}
              {invoice.status === "pending" ? (
                <IssueInvoice invoiceId={invoice.id} title={invoice.title} today={today} />
              ) : null}
              {invoice.status === "voided" ? null : <VoidInvoice invoiceId={invoice.id} title={invoice.title} />}
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

type Status = ProjectFinance["project"]["status"];

function ReleaseAction({ projectId, status, access }: { projectId: string; status: Status; access: FinalAccess }) {
  const released = access.releases.some(({ isActive }) => isActive);
  if (released) return <RevokeRelease projectId={projectId} settled={access.settled} />;
  if (access.isOpen) return null;
  return (
    <ReleaseFinals
      projectId={projectId}
      reopenUntil={status === "completed" ? businessDay(financeLimits.reopenDays) : undefined}
    />
  );
}

/** 用一句话说明客户现在能不能下载正式版、为什么。 */
function Access({ status, access }: { status: Status; access: FinalAccess }) {
  const { isOpen, settled, retainedUntil, releases } = access;
  const active = releases.find(({ isActive }) => isActive);
  return (
    <>
      <p className="flex flex-wrap items-center gap-3">
        <Badge tone={isOpen ? "success" : "neutral"}>{isOpen ? "已开放" : "未开放"}</Badge>
        <span className="text-heading">
          {active
            ? `由 ${active.releasedBy} 放行${active.until ? `，开放到 ${active.until}` : ""}。`
            : isOpen
              ? "款项已结清，客户可以下载已确认的成果。"
              : settled && status === "completed"
                ? `项目完结超过 ${businessDefaults.downloadRetentionMonths} 个月，下载已关闭。`
                : "款项结清后自动开放；需要提前给客户使用时，可以手动放行。"}
        </span>
      </p>
      {isOpen && retainedUntil ? <p className="mt-2 text-sm tabular-nums">下载保留到 {retainedUntil}。</p> : null}
      {releases.length > 0 ? (
        <ul aria-label="放行记录" className="mt-4 divide-y divide-border border-t border-border">
          {releases.map((release) => (
            <li key={release.id} className="py-3">
              <p className="text-heading break-words whitespace-pre-line">{release.reason}</p>
              <p className="text-sm tabular-nums">
                {release.releasedBy} 于 <DateTime value={release.createdAt} /> 放行
                {release.until ? `，开放到 ${release.until}` : ""}
                {release.revokedAt ? (
                  <>
                    ，<DateTime value={release.revokedAt} /> 收回
                  </>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
