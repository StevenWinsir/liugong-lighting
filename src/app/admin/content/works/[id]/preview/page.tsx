import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { adminWorkHref } from "@/config/routes";
import { previewWork } from "@/modules/content";
import { WorkArticle } from "../../../../../(site)/_components/work-article";
import { orNotFound, pageId } from "../../../../../_data/not-found";
import { requireStaff } from "../../../../../_data/session";

export const metadata: Metadata = { title: "预览作品" };

/**
 * 发布前预览。直接读数据库、不经过任何缓存，只有管理员能打开，
 * 因此没有发布的内容不会被缓存后公开（handoff R6 易错点）。
 */
export default async function PreviewWorkPage({
  params,
}: PageProps<"/admin/content/works/[id]/preview">) {
  const actor = await requireStaff("content.manage");
  const id = await pageId(params);
  const work = await orNotFound(previewWork(actor, id));
  return (
    <>
      <Alert
        title="预览，只有工作室管理员能看到"
        action={
          <Button asChild variant="secondary">
            <Link href={adminWorkHref(id)}>返回编辑</Link>
          </Button>
        }
      >
        显示的是最近一次保存的内容，包括还没有审核的图片。
      </Alert>
      {work ? (
        <div className="mt-6 overflow-hidden rounded-card border border-border bg-background">
          <WorkArticle work={work} />
        </div>
      ) : (
        <>
          <h1 className="mt-6 text-h1">暂时不能预览</h1>
          <p className="mt-2">还没有主效果图。请先上传效果图，并把“用在哪里”设为主效果图。</p>
        </>
      )}
    </>
  );
}
