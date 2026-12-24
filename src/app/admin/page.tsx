import { LayoutDashboard } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/business/empty-state";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { routes } from "@/config/routes";
import { can } from "@/modules/identity";
import { inboxQuerySchema, listInbox } from "@/modules/notification";
import { InboxList } from "../_components/inbox-list";
import { listHref, readSearchParams } from "../_data/search-params";
import { requireStaff } from "../_data/session";

export default async function AdminHome({ searchParams }: PageProps<"/admin">) {
  const actor = await requireStaff();
  const { page } = inboxQuerySchema.parse(await readSearchParams(searchParams));
  const inbox = await listInbox(actor, page);
  return (
    <>
      <h1 className="text-h1">工作台</h1>
      <div className="mt-6">
        {inbox.pageCount > 0 ? (
          <InboxList inbox={inbox} />
        ) : (
          <EmptyState
            icon={LayoutDashboard}
            title="还没有待办事项"
            description="询单、报价和项目功能上线后，需要处理的事项会汇总在这里。"
            action={
              can(actor, "member.manage") ? (
                <Button asChild variant="secondary">
                  <Link href={routes.adminMembers}>管理成员</Link>
                </Button>
              ) : null
            }
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination
          page={page}
          pageCount={inbox.pageCount}
          hrefFor={(target) => listHref(routes.admin, { page: target })}
        />
      </div>
    </>
  );
}
