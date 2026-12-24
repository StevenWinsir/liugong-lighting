import type { Metadata } from "next";
import Link from "next/link";
import { formatDateTime } from "@/components/business/date-time";
import { StatusBadge } from "@/components/business/status-badge";
import { Timeline } from "@/components/business/timeline";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { deliverableTypes, projectRoles } from "@/config/business";
import {
  adminDeliverableHref,
  adminInquiryHref,
  adminProjectFinanceHref,
  adminProjectHref,
  adminQuoteHref,
  routes,
} from "@/config/routes";
import { projectWorkflow } from "@/config/workflow";
import { can, listStaff } from "@/modules/identity";
import { getFinalAccess, getProject, listMessages, type ProjectDetail } from "@/modules/project";
import { FactList } from "../../../_components/inquiry-facts";
import { MessageList } from "../../../_components/message-list";
import { Panel } from "../../../_components/panel";
import { messageCursor, olderMessagesHref } from "../../../_data/message-cursor";
import { orNotFound, pageId } from "../../../_data/not-found";
import { requireStaff } from "../../../_data/session";
import { DeliverableDialog } from "./deliverable-dialog";
import {
  AddMember,
  EditPlan,
  MilestoneDialog,
  ProjectTransitions,
  RemoveMember,
  RemoveMilestone,
  StaffMessageForm,
} from "./project-actions";

export const metadata: Metadata = { title: "项目详情" };

export default async function ProjectPage({
  params,
  searchParams,
}: PageProps<"/admin/projects/[id]">) {
  const actor = await requireStaff("project.view");
  const id = await pageId(params);
  const before = await messageCursor(searchParams);
  const [project, messages, members] = await Promise.all([
    orNotFound(getProject(actor, id)),
    listMessages(actor, id, before),
    listStaff(),
  ]);
  const { number, status, version } = project;
  const isAdmin = can(actor, "project.manage");
  // 合同与收款只有管理员能看到，设计师的页面里没有这一块（handoff 12.2）
  const access = isAdmin ? await getFinalAccess(actor, id) : null;
  const isActive = status !== "completed" && status !== "terminated";
  const canManage = isAdmin && isActive;
  const staff = members.map((member) => ({ value: member.id, label: member.name }));
  return (
    <>
      <Breadcrumb items={[{ label: "项目", href: routes.adminProjects }, { label: number }]} />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1">{project.name}</h1>
        <StatusBadge kind="project" state={status} />
        {project.isOverdue ? <Badge tone="danger">已超过计划交付日</Badge> : null}
      </div>
      <p className="mt-1 tabular-nums">
        {number} · 客户 {project.recipient} · 报价{" "}
        <InlineLink href={adminQuoteHref(project.quoteId)}>
          {project.quoteNumber} 第 {project.quoteVersion} 版
        </InlineLink>{" "}
        · 询单{" "}
        <InlineLink href={adminInquiryHref(project.inquiryId)}>{project.inquiryNumber}</InlineLink>
      </p>
      {canManage ? (
        <div className="mt-5 flex flex-wrap gap-3">
          <ProjectTransitions
            projectId={id}
            version={version}
            status={status}
            isPaid={status === "pending" ? access?.firstPaid : access?.settled}
          />
        </div>
      ) : null}
      {project.hasCustomer ? null : (
        <Alert tone="warning" title="客户还没有登录过" className="mt-5 max-w-3xl">
          客户用询单上的邮箱登录后，才能看到这个项目、审核成果。在此之前可以登记线下确认。
        </Alert>
      )}

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Panel
            title="成果"
            action={
              isActive ? (
                <DeliverableDialog
                  projectId={id}
                  includedRevisions={project.includedRevisions}
                  milestones={project.milestones}
                  canSetRevisions={isAdmin}
                />
              ) : null
            }
          >
            <Deliverables project={project} />
          </Panel>
          <Panel title="项目留言">
            <MessageList
              items={messages.items}
              showVisibility
              olderHref={olderMessagesHref(adminProjectHref(id), messages)}
            />
            <div className="mt-6 border-t border-border pt-6">
              <StaffMessageForm projectId={id} />
            </div>
          </Panel>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Panel
            title="计划"
            action={
              canManage ? (
                <EditPlan projectId={id} version={version} plan={project} staff={staff} />
              ) : null
            }
          >
            <FactList
              facts={[
                ["负责人", project.manager ?? "未指定"],
                ["计划开始", project.plannedStartOn ?? "未定"],
                ["计划交付", project.plannedDeliveryOn ?? "未定"],
                ...(project.deliveredOn ? ([["实际交付", project.deliveredOn]] as const) : []),
                ...(project.pausedDays > 0
                  ? ([["累计暂停", `${project.pausedDays} 天，不计入工期`]] as const)
                  : []),
              ]}
            />
            <dl className="mt-4 border-t border-border pt-4">
              <dt className="text-sm">报价里约定的时间安排</dt>
              <dd className="mt-1 break-words whitespace-pre-line text-heading">
                {project.schedule || "未填写"}
              </dd>
            </dl>
            {project.settlementNote ? (
              <dl className="mt-4 border-t border-border pt-4">
                <dt className="text-sm">款项处理</dt>
                <dd className="mt-1 break-words whitespace-pre-line text-heading">
                  {project.settlementNote}
                </dd>
              </dl>
            ) : null}
          </Panel>
          {access ? (
            <Panel title="合同与收款">
              <FactList
                facts={[
                  ["合同", access.hasContract ? "已登记" : "还没有登记"],
                  ["款项", access.settled ? "已结清" : access.firstPaid ? "首笔款已到，未结清" : "首笔款未收齐"],
                  ["正式版", access.isOpen ? "客户可以下载已确认的成果" : "还没有向客户开放"],
                ]}
              />
              <p className="mt-4 border-t border-border pt-4">
                <InlineLink href={adminProjectFinanceHref(id)}>
                  {access.hasContract ? "查看合同、收款和发票" : "登记合同和收款"}
                </InlineLink>
              </p>
            </Panel>
          ) : null}
          <Panel title="里程碑" action={canManage ? <MilestoneDialog projectId={id} /> : null}>
            {project.milestones.length > 0 ? (
              <Timeline
                items={project.milestones.map((milestone) => ({
                  id: milestone.id,
                  title: milestone.name,
                  state: milestone.completedOn ? "done" : "upcoming",
                  time: milestone.completedOn ?? milestone.plannedOn ?? undefined,
                  detail: (
                    <>
                      {milestone.isOverdue ? <Badge tone="danger">已超期</Badge> : null}
                      {canManage ? (
                        <div className="flex">
                          <MilestoneDialog projectId={id} milestone={milestone} />
                          <RemoveMilestone projectId={id} milestone={milestone} />
                        </div>
                      ) : null}
                    </>
                  ),
                }))}
              />
            ) : (
              <p>还没有里程碑。客户会在门户里看到这里的安排。</p>
            )}
          </Panel>
          <Panel
            title="成员"
            action={canManage ? <AddMember projectId={id} staff={staff} /> : null}
          >
            {project.members.length > 0 ? (
              <ul aria-label="项目成员" className="-my-2 divide-y divide-border">
                {project.members.map(({ userId, name, role }) => (
                  <li key={userId} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block break-all text-heading">{name}</span>
                      <span className="text-sm">{projectRoles[role]}</span>
                    </span>
                    {isAdmin ? <RemoveMember projectId={id} userId={userId} name={name ?? ""} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p>还没有添加成员。负责人不用添加，也能上传成果。</p>
            )}
          </Panel>
          <Panel title="状态记录">
            <Timeline
              items={project.history.map((entry, index) => ({
                id: entry.id,
                title: projectWorkflow[entry.to].label,
                state: index === project.history.length - 1 && isActive ? "current" : "done",
                time: formatDateTime(entry.createdAt),
                detail: (
                  <>
                    <p>{entry.actor ?? "系统"}</p>
                    {entry.reason ? <p className="whitespace-pre-line">{entry.reason}</p> : null}
                  </>
                ),
              }))}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}

function InlineLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-link underline underline-offset-4">
      {children}
    </Link>
  );
}

function Deliverables({ project }: { project: ProjectDetail }) {
  if (project.deliverables.length === 0) {
    return <p>还没有成果。按报价里的内容，把要交付的每一项加进来。</p>;
  }
  return (
    <ul aria-label="成果" className="-my-3 divide-y divide-border">
      {project.deliverables.map((item) => (
        <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
          <div className="min-w-0 grow basis-60">
            <InlineLink href={adminDeliverableHref(project.id, item.id)}>{item.name}</InlineLink>
            <p className="text-sm tabular-nums">
              {deliverableTypes[item.type]}
              {item.isRequired ? "" : " · 非必交"}
              {item.submittedVersion ? ` · 第 ${item.submittedVersion} 版` : " · 还没有提交过"} · 剩余修改{" "}
              {item.remaining} 次
            </p>
          </div>
          <StatusBadge kind="deliverable" state={item.status} />
        </li>
      ))}
    </ul>
  );
}
