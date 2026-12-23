import { FolderOpen } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { StatusBadge } from "@/components/business/status-badge";
import { Timeline } from "@/components/business/timeline";
import { PortalShell } from "@/components/layout/portal-shell";
import { Button } from "@/components/ui/button";
import { portalNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { previews, toPreview } from "../_components/preview-navigation";

export const metadata = { title: "客户门户框架预览" };

export default function PortalPreview() {
  return (
    <PortalShell
      homeHref={previews.portal}
      navigation={toPreview(portalNavigation, previews.portal)}
      account={
        <Button asChild variant="ghost">
          <Link href={routes.designSystem}>返回展示页</Link>
        </Button>
      }
    >
      <h1 className="text-h1">概览</h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="rounded-card border border-border bg-background p-6">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-h3">布局预览项目</h2>
            <StatusBadge kind="project" state="in_progress" />
          </div>
          <div className="mt-6">
            <Timeline
              items={[
                { id: "sign", title: "签约启动", state: "done", time: "2026-01-05" },
                { id: "concept", title: "方案设计", state: "current", detail: "正在制作效果图" },
                { id: "drawing", title: "施工图", state: "upcoming" },
              ]}
            />
          </div>
        </section>
        <EmptyState
          icon={FolderOpen}
          title="还没有新消息"
          description="报价、成果有更新时会显示在这里。"
        />
      </div>
    </PortalShell>
  );
}
