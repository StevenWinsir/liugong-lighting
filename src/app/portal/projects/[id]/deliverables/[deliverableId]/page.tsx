import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Lock } from "lucide-react";
import { DateTime } from "@/components/business/date-time";
import { DownloadLink } from "@/components/business/download-link";
import { StatusBadge } from "@/components/business/status-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { answerChannels, deliverableTypes } from "@/config/business";
import { fileHref, portalProjectHref, routes } from "@/config/routes";
import { formatBytes } from "@/modules/file";
import { getMyDeliverable, type MyDeliverable, type MyVersion } from "@/modules/project";
import { RefreshWhilePending } from "../../../../../_components/refresh-while-pending";
import { Panel } from "../../../../../_components/panel";
import { childId, orNotFound } from "../../../../../_data/not-found";
import { requireCustomer } from "../../../../../_data/session";
import { ApproveVersion, RequestChanges } from "./review-actions";

export const metadata: Metadata = { title: "成果审核" };

export default async function MyDeliverablePage({
  params,
}: PageProps<"/portal/projects/[id]/deliverables/[deliverableId]">) {
  const actor = await requireCustomer();
  const deliverable = await orNotFound(
    getMyDeliverable(actor, await childId(params, "deliverableId")),
  );
  const [latest, ...older] = deliverable.versions;
  return (
    <>
      <Breadcrumb
        items={[
          { label: "项目", href: routes.portalProjects },
          { label: deliverable.projectName, href: portalProjectHref(deliverable.projectId) },
          { label: deliverable.name },
        ]}
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-h1">{deliverable.name}</h1>
        <StatusBadge kind="deliverable" state={deliverable.status} />
      </div>
      <p className="mt-1 tabular-nums">
        {deliverableTypes[deliverable.type]} · 剩余修改 {deliverable.remaining} 次
      </p>
      <div className="mt-6 grid max-w-4xl grid-cols-1 gap-6">
        {latest ? (
          <>
            <Situation deliverable={deliverable} latest={latest} />
            <Panel title={`第 ${latest.versionNumber} 版`}>
              <VersionContent version={latest} isLatest />
            </Panel>
            {older.length > 0 ? (
              <Panel title="之前的版本">
                {older.map((version) => (
                  <details key={version.id} className="border-t border-border first:border-t-0">
                    <summary className="flex min-h-11 cursor-pointer items-center py-2 font-medium text-link">
                      第 {version.versionNumber} 版
                    </summary>
                    <div className="pb-6">
                      <VersionContent version={version} />
                    </div>
                  </details>
                ))}
              </Panel>
            ) : null}
          </>
        ) : (
          <Alert title="这项成果还在制作">做好后会通知您来查看和确认。</Alert>
        )}
      </div>
    </>
  );
}

/** 现在需要客户做什么。 */
function Situation({ deliverable, latest }: { deliverable: MyDeliverable; latest: MyVersion }) {
  const { id, status, remaining, projectId } = deliverable;
  const target = { deliverableId: id, versionId: latest.id, versionNumber: latest.versionNumber };
  if (status === "approved") {
    return (
      <Alert tone="success" title="这项成果已经确认">
        {latest.finalsOpen ? "正式版已经开放，可以在下面下载。" : "款项结清后，正式版会在下面开放下载。"}
      </Alert>
    );
  }
  if (status !== "in_review") {
    return <Alert title="我们正在按意见修改">改好后会通知您来看新版本。</Alert>;
  }
  if (latest.files.some(({ kind, reviewReady }) => kind === "preview" && !reviewReady)) {
    return (
      <Alert title={`第 ${latest.versionNumber} 版的审核稿正在生成`}>
        <RefreshWhilePending />
        通常几分钟内完成，好了以后这里会自动显示，再请您确认或提出修改意见。
      </Alert>
    );
  }
  return (
    <Alert
      title={`请审核第 ${latest.versionNumber} 版`}
      action={
        <div className="flex flex-wrap gap-3">
          <ApproveVersion {...target} />
          {remaining > 0 ? <RequestChanges {...target} remaining={remaining} /> : null}
        </div>
      }
    >
      {remaining > 0 ? (
        <p>没有问题请确认；需要调整请提出修改意见，还可以提 {remaining} 次。</p>
      ) : (
        <p>
          约定的修改次数已经用完，继续修改需要另行报价。请在
          <Link
            href={portalProjectHref(projectId)}
            className="text-link underline underline-offset-4"
          >
            项目留言
          </Link>
          里告诉我们，或直接与我们联系。
        </p>
      )}
    </Alert>
  );
}

const images = ["jpg", "png", "webp"];

function VersionContent({ version, isLatest = false }: { version: MyVersion; isLatest?: boolean }) {
  const previews = version.files.filter(({ kind }) => kind === "preview");
  const finals = version.files.filter(({ kind }) => kind === "final");
  return (
    <div className="grid grid-cols-1 gap-6">
      <div>
        {version.submittedAt ? (
          <p className="text-sm">
            <DateTime value={version.submittedAt} /> 提交
          </p>
        ) : null}
        <p className="mt-2 break-words whitespace-pre-line text-heading">{version.note}</p>
      </div>
      <ul aria-label={`第 ${version.versionNumber} 版审核稿`} className="grid grid-cols-1 gap-6">
        {previews.map((file) => (
          <li key={file.fileId}>
            {file.reviewReady && images.includes(file.extension) ? (
              <a
                href={fileHref.preview(file.fileId)}
                target="_blank"
                rel="noopener"
                className="block overflow-hidden rounded-control border border-border"
              >
                {/* 私有文件每次访问都要核对权限，不经过图片优化。宽高只用来在加载前占位 */}
                <Image
                  src={fileHref.reviewImage(file.fileId)}
                  alt={`${file.name}的审核稿`}
                  width={1920}
                  height={1280}
                  unoptimized
                  className="h-auto w-full"
                />
                <span className="sr-only">（新窗口打开大图）</span>
              </a>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="min-w-0 grow basis-52">
                <span className="block break-all text-heading">{file.name}</span>
                <span className="text-sm">{formatBytes(file.size)}</span>
              </span>
              {file.reviewReady ? (
                <>
                  <Button asChild variant="secondary" className="px-3 text-sm">
                    <a href={fileHref.preview(file.fileId)} target="_blank" rel="noopener">
                      打开<span className="sr-only">{file.name}（新窗口）</span>
                    </a>
                  </Button>
                  <DownloadLink href={fileHref.download(file.fileId)} name={file.name}>
                    下载审核稿
                  </DownloadLink>
                </>
              ) : (
                <Badge>审核稿正在生成</Badge>
              )}
            </div>
          </li>
        ))}
      </ul>
      {finals.length > 0 ? (
        <section aria-label={`第 ${version.versionNumber} 版正式版文件`} className="border-t border-border pt-4">
          <h3 className="flex items-center gap-2 font-medium text-heading">
            {version.finalsOpen ? null : <Lock aria-hidden className="size-4" />}
            正式版文件
          </h3>
          <p className="mt-1 text-sm">
            {version.finalsOpen
              ? "没有水印，可以正式使用。请及时下载并妥善保存。"
              : isLatest
                ? "已经准备好。您确认成果，并且款项结清后，才能下载。"
                : "这一版已经被新的版本替代，不提供正式版。"}
          </p>
          <ul className="mt-2 grid gap-1">
            {finals.map((file) => (
              <li key={file.fileId} className="flex flex-wrap items-center gap-x-3">
                <span className="min-w-0 grow basis-52 break-all">
                  <span className="text-heading">{file.name}</span>{" "}
                  <span className="text-sm">{formatBytes(file.size)}</span>
                </span>
                {version.finalsOpen ? (
                  <DownloadLink href={fileHref.download(file.fileId)} name={file.name}>
                    下载正式版
                  </DownloadLink>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {version.reviews.map((review) => (
        <section
          key={review.id}
          aria-label={`第 ${version.versionNumber} 版审核记录`}
          className="rounded-control border border-border bg-surface p-4"
        >
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <StatusBadge kind="deliverable" state={review.conclusion} />
            <span>
              {review.channel === "offline"
                ? `${answerChannels.offline}，由工作室登记`
                : review.isMine
                  ? "您本人操作"
                  : answerChannels.customer}
            </span>
            <DateTime value={review.createdAt} />
          </p>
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
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ))}
    </div>
  );
}
