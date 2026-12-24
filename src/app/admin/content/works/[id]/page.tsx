import type { Metadata } from "next";
import { DateTime } from "@/components/business/date-time";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { workScoreItems } from "@/config/business";
import { routes } from "@/config/routes";
import { getManagedWork, type ManagedWork } from "@/modules/content";
import { Panel } from "../../../../_components/panel";
import { orNotFound, pageId } from "../../../../_data/not-found";
import { requireStaff } from "../../../../_data/session";
import { WorkInfoForm } from "../info-form";
import { AssetsEditor } from "./assets-editor";
import { AuthorizationsEditor } from "./authorizations-editor";
import { PublishPanel } from "./publish-panel";
import { ScoreForm } from "./score-form";

export const metadata: Metadata = { title: "编辑作品" };

/** 一个作品的全部内容。每一块单独保存，共用一个版本号。 */
export default async function EditWorkPage({ params }: PageProps<"/admin/content/works/[id]">) {
  const actor = await requireStaff("content.manage");
  const work = await orNotFound(getManagedWork(actor, await pageId(params)));
  const { id, version } = work;
  return (
    <>
      <Breadcrumb items={[{ label: "作品", href: routes.adminContent }, { label: work.title }]} />
      <h1 className="mt-2 text-h1">{work.title}</h1>
      <div className="mt-6 grid max-w-4xl grid-cols-1 gap-6">
        <Panel title="发布">
          <PublishPanel
            workId={id}
            version={version}
            slug={work.slug}
            isPublished={work.isPublished}
            problems={work.problems}
          />
        </Panel>
        <Panel title="图片和方案册">
          <AssetsEditor
            workId={id}
            version={version}
            initialAssets={work.assets.flatMap((asset) =>
              asset.fileId
                ? [
                    {
                      fileId: asset.fileId,
                      name: asset.fileName ?? "图片",
                      thumbnail: asset.thumbnail ?? "",
                      type: asset.type,
                      placement: asset.placement ?? undefined,
                      drawingNumber: asset.drawingNumber ?? "",
                      title: asset.title ?? "",
                      caption: asset.caption ?? "",
                      alt: asset.alt,
                      source: asset.source,
                      license: asset.license,
                      aiGenerated: asset.aiGenerated,
                      reviewed: asset.reviewed,
                      warning: asset.warning,
                    },
                  ]
                : [],
            )}
            initialBrochure={work.brochure}
          />
        </Panel>
        <Panel title="作品资料">
          <WorkInfoForm work={{ workId: id, version }} values={work} />
        </Panel>
        {work.type === "real_project" ? (
          <Panel title="展示授权">
            <AuthorizationsEditor
              workId={id}
              version={version}
              initial={work.authorizations.map((item) => ({
                ...item,
                validUntil: item.validUntil ?? "",
              }))}
            />
          </Panel>
        ) : null}
        <Panel title="评分">
          <ScoreForm workId={id} version={version} />
          <ScoreHistory scores={work.scores} />
        </Panel>
      </div>
    </>
  );
}

function ScoreHistory({ scores }: { scores: ManagedWork["scores"] }) {
  if (scores.length === 0) return null;
  const items = Object.entries(workScoreItems) as [keyof typeof workScoreItems, string][];
  return (
    <div className="mt-8">
      <h3 className="mb-3 text-h3">评分记录</h3>
      <Table label="评分记录">
        <thead>
          <TableRow>
            <TableHead>时间</TableHead>
            <TableHead>评分人</TableHead>
            {items.map(([key, label]) => (
              <TableHead key={key} numeric>
                {label}
              </TableHead>
            ))}
            <TableHead>意见</TableHead>
          </TableRow>
        </thead>
        <tbody>
          {scores.map((score) => (
            <TableRow key={score.id}>
              <TableCell>
                <DateTime value={score.createdAt} />
              </TableCell>
              <TableCell>{score.reviewer}</TableCell>
              {items.map(([key]) => (
                <TableCell key={key} numeric>
                  {score[key]}
                </TableCell>
              ))}
              <TableCell className="min-w-60 whitespace-normal">{score.comment ?? "—"}</TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
