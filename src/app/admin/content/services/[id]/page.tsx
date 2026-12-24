import type { Metadata } from "next";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { routes } from "@/config/routes";
import { getManagedService } from "@/modules/content";
import { orNotFound, pageId } from "../../../../_data/not-found";
import { requireStaff } from "../../../../_data/session";
import { ServiceForm } from "./service-form";

export const metadata: Metadata = { title: "编辑服务项" };

export default async function EditServicePage({
  params,
}: PageProps<"/admin/content/services/[id]">) {
  const actor = await requireStaff("content.manage");
  const service = await orNotFound(getManagedService(actor, await pageId(params)));
  return (
    <>
      <Breadcrumb
        items={[{ label: "服务项", href: routes.adminServices }, { label: service.name }]}
      />
      <h1 className="mt-2 text-h1">{service.name}</h1>
      <div className="mt-6 max-w-4xl rounded-card border border-border bg-background p-5 md:p-6">
        <ServiceForm service={service} />
      </div>
    </>
  );
}
