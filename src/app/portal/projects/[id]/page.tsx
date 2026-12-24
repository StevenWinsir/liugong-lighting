import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/business/status-badge";
import { Timeline } from "@/components/business/timeline";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { deliverableTypes } from "@/config/business";
import { portalDeliverableHref, portalProjectHref, portalQuoteHref, routes } from "@/config/routes";
import { getMyProject, listMessages, type MyProject, type ProjectStatus } from "@/modules/project";
import { getMyProjectFinance } from "@/modules/finance";
import { FactList } from "../../../_components/inquiry-facts";
import { MessageList } from "../../../_components/message-list";
import { Panel } from "../../../_components/panel";
import { messageCursor, olderMessagesHref } from "../../../_data/message-cursor";
import { orNotFound, pageId } from "../../../_data/not-found";
import { requireCustomer } from "../../../_data/session";
import { LinkCard } from "../../_components/link-card";
import { FinancePanel } from "./finance-panel";
import { MessageForm } from "./message-form";

export const metadata: Metadata = { title: "项目详情" };

/** 每种状态告诉客户现在在做什么。 */
const explanations: Record<ProjectStatus, string> = {
  pending: "项目已经建立，我们正在安排开工。",
  in_progress: "我们正在制作。成果完成后会通知您来审核。",
  paused: "项目已暂停，暂停的时间不计入工期。",
  delivered: "必交的成果已经全部确认并交付。",
  completed: "项目已经完结。",
  terminated: "项目已经终止。如有疑问请联系我们。",
};

export default async function MyProjectPage({
  params,
  searchParams,
}: PageProps<"/portal/projects/[id]">) {
  const actor = await requireCustomer();
  const id = await pageId(params);
  const before = await messageCursor(searchParams);
  const project = await orNotFound(getMyProject(actor, id));
  const [messages, finance] = await Promise.all([
    listMessages(actor, id, before),
    getMyProjectFinance(actor, id),
  ]);
  const { number, status } = project;
  return (
    <>
      <Breadcrumb items={[{ label: "项目", href: routes.portalProjects }, { label: number }]} />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1">{project.name}</h1>
        <StatusBadge kind="project" state={status} />
      </div>
      <p className="mt-2">{explanations[status]}</p>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Panel title="成果">
            <Deliverables project={project} />
          </Panel>
          {finance ? <FinancePanel finance={finance} /> : null}
          <Panel title="留言">
            <MessageList
              items={messages.items}
              showVisibility={false}
              olderHref={olderMessagesHref(portalProjectHref(id), messages)}
            />
            <div className="mt-6 border-t border-border pt-6">
              <MessageForm projectId={id} />
            </div>
          </Panel>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Panel title="项目信息">
            <FactList
              facts={[
                ["项目编号", number],
                ["计划开始", project.plannedStartOn ?? "待定"],
                ["计划交付", project.plannedDeliveryOn ?? "待定"],
                ...(project.deliveredOn ? ([["实际交付", project.deliveredOn]] as const) : []),
                [
                  "报价",
                  <Link
                    key="quote"
                    href={portalQuoteHref(project.quoteId)}
                    className="text-link tabular-nums underline underline-offset-4"
                  >
                    {project.quoteNumber}
                  </Link>,
                ],
              ]}
            />
          </Panel>
          {project.milestones.length > 0 ? (
            <Panel title="进度安排">
              <Timeline
                items={project.milestones.map((milestone) => ({
                  id: milestone.id,
                  title: milestone.name,
                  state: milestone.completedOn ? "done" : "upcoming",
                  time:
                    milestone.completedOn ??
                    (milestone.plannedOn ? `计划 ${milestone.plannedOn}` : undefined),
                }))}
              />
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Deliverables({ project }: { project: MyProject }) {
  if (project.deliverables.length === 0) return <p>成果清单还在安排，确定后会显示在这里。</p>;
  // 需要客户处理的排在前面
  const items = project.deliverables.toSorted(
    (a, b) => Number(b.status === "in_review") - Number(a.status === "in_review"),
  );
  return (
    <ul aria-label="成果" className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <LinkCard
            href={portalDeliverableHref(project.id, item.id)}
            title={item.name}
            badge={<StatusBadge kind="deliverable" state={item.status} />}
          >
            <span className="mt-1 block text-sm tabular-nums">
              {deliverableTypes[item.type]}
              {item.submittedVersion ? ` · 第 ${item.submittedVersion} 版` : ""} · 剩余修改{" "}
              {item.remaining} 次
            </span>
          </LinkCard>
        </li>
      ))}
    </ul>
  );
}
