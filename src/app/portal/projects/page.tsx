import type { Metadata } from "next";
import { FolderKanban } from "lucide-react";
import { z } from "zod";
import { EmptyState } from "@/components/business/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { routes } from "@/config/routes";
import { listMyProjects } from "@/modules/project";
import { listHref, readSearchParams } from "../../_data/search-params";
import { requireCustomer } from "../../_data/session";
import { ProjectCards } from "../_components/project-cards";

export const metadata: Metadata = { title: "项目" };

const querySchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).catch(1) });

export default async function MyProjectsPage({ searchParams }: PageProps<"/portal/projects">) {
  const actor = await requireCustomer();
  const { page } = querySchema.parse(await readSearchParams(searchParams));
  const { items, pageCount } = await listMyProjects(actor, page);
  return (
    <>
      <h1 className="text-h1">项目</h1>
      <div className="mt-6">
        {items.length > 0 ? (
          <ProjectCards label="我的项目" items={items} />
        ) : (
          <EmptyState
            icon={FolderKanban}
            title="还没有项目"
            description="您接受报价后，项目会自动建立，进度和成果都在这里查看。"
          />
        )}
      </div>
      <div className="mt-4">
        <Pagination
          page={page}
          pageCount={pageCount}
          hrefFor={(target) => listHref(routes.portalProjects, { page: target })}
        />
      </div>
    </>
  );
}
