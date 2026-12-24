import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { EmptyState } from "@/components/business/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { routes } from "@/config/routes";
import { inboxQuerySchema, listInbox } from "@/modules/notification";
import { InboxList } from "../../_components/inbox-list";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireCustomer } from "../../_data/session";

export const metadata: Metadata = { title: "消息" };

export default async function MessagesPage({ searchParams }: PageProps<"/portal/messages">) {
  const actor = await requireCustomer();
  const { page } = inboxQuerySchema.parse(await readSearchParams(searchParams));
  const inbox = await listInbox(actor, page);
  return (
    <>
      <h1 className="text-h1">消息</h1>
      <div className="mt-6">
        {inbox.pageCount > 0 ? (
          <InboxList inbox={inbox} />
        ) : (
          <EmptyState
            icon={Bell}
            title="还没有消息"
            description="报价、设计成果和项目留言有更新时，会在这里通知您，同时发送邮件。"
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination
          page={page}
          pageCount={inbox.pageCount}
          hrefFor={(target) => listHref(routes.portalMessages, { page: target })}
        />
      </div>
    </>
  );
}
