import { Construction } from "lucide-react";
import { EmptyState } from "@/components/business/empty-state";
import { messages } from "@/config/messages";

/** 导航中已有、但还没轮到开发的栏目。对应轮次建好页面后自动被取代。 */
export function PendingSection({ title }: { title: string }) {
  return (
    <>
      <h1 className="text-h1">{title}</h1>
      <div className="mt-6">
        <EmptyState
          icon={Construction}
          title={messages.sectionPending}
          description="功能上线后，相关内容会显示在这里。"
        />
      </div>
    </>
  );
}
