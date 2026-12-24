import type { Metadata } from "next";
import { DateTime, formatDateTime } from "@/components/business/date-time";
import { StatusBadge } from "@/components/business/status-badge";
import { Timeline } from "@/components/business/timeline";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { answerChannels, deliverableFileKinds, deliverableTypes } from "@/config/business";
import { adminProjectHref, routes } from "@/config/routes";
import { deliverableWorkflow } from "@/config/workflow";
import { can } from "@/modules/identity";
import { getDeliverable, type DeliverableDetail } from "@/modules/project";
import type { FileKind } from "@/modules/project/client";
import { FileLines } from "../../../../../_components/file-lines";
import { FactList } from "../../../../../_components/inquiry-facts";
import { RefreshWhilePending } from "../../../../../_components/refresh-while-pending";
import { Panel } from "../../../../../_components/panel";
import { childId, orNotFound } from "../../../../../_data/not-found";
import { requireStaff } from "../../../../../_data/session";
import { DeliverableDialog } from "../../deliverable-dialog";
import {
  DeleteDeliverable,
  DeliverableUploader,
  GrantRevisions,
  OfflineReview,
  RemoveFile,
  ReopenDeliverable,
  ResolveComment,
  SubmitForReview,
} from "./deliverable-actions";

export const metadata: Metadata = { title: "成果详情" };

type Version = DeliverableDetail["versions"][number];
const kinds = Object.keys(deliverableFileKinds) as FileKind[];
const kindHints: Record<FileKind, string> = {
  preview: "客户审核时看的文件。提交后自动加上“审核稿”水印，客户只能看到带水印的。",
  final: "正式交付的源文件。提交后客户只看得到文件名，确认并结清款项后才能下载。",
};

export default async function DeliverablePage({
  params,
}: PageProps<"/admin/projects/[id]/deliverables/[deliverableId]">) {
  const actor = await requireStaff("project.view");
  const deliverable = await orNotFound(getDeliverable(actor, await childId(params, "deliverableId")));
  const { id, projectId, status, projectStatus, versions } = deliverable;
  const isAdmin = can(actor, "project.manage");
  const isActive = projectStatus !== "completed" && projectStatus !== "terminated";
  const submitted = versions.filter(({ submittedAt }) => submittedAt);
  const draft = versions.find(({ submittedAt }) => !submittedAt);
  const latest = submitted[0];
  const isPreparing = status === "drafting" || status === "changes_requested";
  return (
    <>
      <Breadcrumb
        items={[
          { label: "项目", href: routes.adminProjects },
          { label: deliverable.projectNumber, href: adminProjectHref(projectId) },
          { label: deliverable.name },
        ]}
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1">{deliverable.name}</h1>
        <StatusBadge kind="deliverable" state={status} />
      </div>
      <p className="mt-1">{deliverable.projectName}</p>
      {isActive ? (
        <div className="mt-5 flex flex-wrap gap-3">
          {isAdmin && status === "in_review" && latest ? (
            <OfflineReview deliverableId={id} versionId={latest.id} />
          ) : null}
          {isAdmin && status === "approved" && projectStatus !== "delivered" ? (
            <ReopenDeliverable deliverableId={id} />
          ) : null}
          {isAdmin && status !== "approved" ? <GrantRevisions deliverableId={id} /> : null}
          <DeliverableDialog
            projectId={projectId}
            includedRevisions={deliverable.includedRevisions}
            milestones={deliverable.milestones}
            deliverable={deliverable}
            canSetRevisions={isAdmin}
          />
          {submitted.length === 0 ? (
            <DeleteDeliverable projectId={projectId} deliverableId={id} name={deliverable.name} />
          ) : null}
        </div>
      ) : null}

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          {isActive && isPreparing ? (
            <Panel title={`准备第 ${(latest?.versionNumber ?? 0) + 1} 版`}>
              <Prepare deliverable={deliverable} draft={draft} />
            </Panel>
          ) : null}
          {submitted.map((version) => (
            <Panel key={version.id} title={`第 ${version.versionNumber} 版`}>
              <SubmittedVersion
                version={version}
                vouchers={deliverable.vouchers}
                canResolve={isActive && status === "changes_requested" && version.id === latest?.id}
              />
            </Panel>
          ))}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Panel title="成果信息">
            <FactList
              facts={[
                ["类型", deliverableTypes[deliverable.type]],
                ["交付要求", deliverable.isRequired ? "必交" : "非必交"],
                [
                  "所属里程碑",
                  deliverable.milestones.find((item) => item.id === deliverable.milestoneId)?.name ??
                    "没有归入",
                ],
                [
                  "修改次数",
                  `约定 ${deliverable.includedRevisions} 次${deliverable.grantedRevisions > 0 ? `，另放行 ${deliverable.grantedRevisions} 次` : ""}，已用 ${deliverable.usedRevisions} 次，剩余 ${deliverable.remaining} 次`,
                ],
              ]}
            />
          </Panel>
          <Panel title="状态记录">
            <Timeline
              items={deliverable.history.map((entry, index) => ({
                id: entry.id,
                title: deliverableWorkflow[entry.to].label,
                state:
                  index === deliverable.history.length - 1 && status !== "approved"
                    ? "current"
                    : "done",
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

function Prepare({ deliverable, draft }: { deliverable: DeliverableDetail; draft?: Version }) {
  if (deliverable.projectStatus === "paused") {
    return <Alert title="项目已暂停">恢复项目后才能上传和提交成果。</Alert>;
  }
  return (
    <div className="grid gap-8">
      {kinds.map((kind) => {
        const files = draft?.files.filter((file) => file.kind === kind) ?? [];
        return (
          <section key={kind} aria-labelledby={`${kind}-title`}>
            <h3 id={`${kind}-title`} className="font-medium text-heading">
              {deliverableFileKinds[kind]}
            </h3>
            <p className="mt-1 mb-3 text-sm">{kindHints[kind]}</p>
            {files.length > 0 ? (
              <div className="mb-4">
                <FileLines
                  label={`准备中的${deliverableFileKinds[kind]}`}
                  items={files}
                  actionFor={(fileId, name) => (
                    <RemoveFile deliverableId={deliverable.id} fileId={fileId} name={name} />
                  )}
                />
              </div>
            ) : null}
            <DeliverableUploader deliverableId={deliverable.id} kind={kind} />
          </section>
        );
      })}
      <div className="border-t border-border pt-6">
        {deliverable.projectStatus === "pending" ? (
          <p>项目还没有启动。文件可以先传好，启动后再提交给客户审核。</p>
        ) : (
          <SubmitForReview deliverableId={deliverable.id} />
        )}
      </div>
    </div>
  );
}

function SubmittedVersion({
  version,
  vouchers,
  canResolve,
}: {
  version: Version;
  vouchers: DeliverableDetail["vouchers"];
  canResolve: boolean;
}) {
  const pending = version.files.filter((file) => file.kind === "preview" && !file.reviewReady);
  return (
    <div className="grid grid-cols-1 gap-6">
      <div>
        <p className="text-sm">
          {version.submittedBy ?? "已删除的成员"}于{" "}
          {version.submittedAt ? <DateTime value={version.submittedAt} /> : null} 提交
        </p>
        <p className="mt-2 break-words whitespace-pre-line text-heading">{version.note}</p>
      </div>
      {pending.length > 0 ? (
        <Alert tone="warning" title={`${pending.length} 个预览版的水印还在生成`}>
          <RefreshWhilePending />
          生成前客户看不到，也不能答复。超过几分钟还没有好，请管理员到“任务”页查看原因。
        </Alert>
      ) : null}
      {kinds.map((kind) => (
        <section key={kind} aria-label={`第 ${version.versionNumber} 版${deliverableFileKinds[kind]}`}>
          <h3 className="font-medium text-heading">{deliverableFileKinds[kind]}</h3>
          <FileLines
            label={deliverableFileKinds[kind]}
            items={version.files.filter((file) => file.kind === kind)}
          />
        </section>
      ))}
      {version.reviews.map((review) => (
        <section
          key={review.id}
          aria-label={`第 ${version.versionNumber} 版审核记录`}
          className="rounded-control border border-border bg-surface p-4"
        >
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <StatusBadge kind="deliverable" state={review.conclusion} />
            <Badge tone={review.channel === "offline" ? "warning" : "neutral"}>
              {answerChannels[review.channel]}
            </Badge>
            <span className="text-heading">
              {review.channel === "offline" ? "登记人 " : ""}
              {review.actor}
            </span>
            <DateTime value={review.createdAt} />
            <span className="tabular-nums">IP {review.ip}</span>
          </p>
          {review.note ? (
            <p className="mt-3 break-words whitespace-pre-line text-heading">{review.note}</p>
          ) : null}
          {review.comments.length > 0 ? (
            <ol className="mt-3 grid gap-3">
              {review.comments.map((comment, index) => (
                <li key={comment.id} className="border-t border-border pt-3">
                  <p className="break-words whitespace-pre-line text-heading">
                    {index + 1}. {comment.content}
                  </p>
                  {comment.resolution ? (
                    <p className="mt-1 text-sm break-words whitespace-pre-line">
                      处理：{comment.resolution}
                    </p>
                  ) : null}
                  {canResolve ? (
                    <div className="mt-2">
                      <ResolveComment
                        commentId={comment.id}
                        content={comment.content}
                        resolution={comment.resolution}
                      />
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
          <ReviewVouchers items={vouchers.filter(({ reviewId }) => reviewId === review.id)} />
          <details className="mt-3 text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center text-link">
              当时的文件清单和校验值
            </summary>
            <ul className="grid gap-2">
              {review.files.map((file) => (
                <li key={file.fileId}>
                  <span className="break-all text-heading">
                    {deliverableFileKinds[file.kind]}：{file.name}
                  </span>
                  <code className="block font-mono text-xs break-all">{file.checksum}</code>
                </li>
              ))}
            </ul>
          </details>
        </section>
      ))}
    </div>
  );
}

function ReviewVouchers({ items }: { items: DeliverableDetail["vouchers"] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-3 border-t border-border pt-3">
      <p className="text-sm">凭证</p>
      <FileLines label="凭证" items={items} />
    </div>
  );
}
