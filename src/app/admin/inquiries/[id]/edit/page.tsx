import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { adminInquiryHref, routes } from "@/config/routes";
import { getInquiry } from "@/modules/inquiry";
import { orNotFound, pageId } from "../../../../_data/not-found";
import { requireStaff } from "../../../../_data/session";
import { EditInquiryForm } from "../../inquiry-fields";

export const metadata: Metadata = { title: "修改询单资料" };

export default async function EditInquiryPage({ params }: PageProps<"/admin/inquiries/[id]/edit">) {
  const actor = await requireStaff("inquiry.view");
  const inquiry = await orNotFound(getInquiry(actor, await pageId(params)));
  if (!inquiry.canHandle) notFound();
  return (
    <>
      <Breadcrumb
        items={[
          { label: "询单", href: routes.adminInquiries },
          { label: inquiry.number, href: adminInquiryHref(inquiry.id) },
          { label: "修改资料" },
        ]}
      />
      <h1 className="mt-2 text-h1">修改资料</h1>
      <div className="mt-6 max-w-3xl rounded-card border border-border bg-background p-6">
        <EditInquiryForm inquiryId={inquiry.id} version={inquiry.version} values={inquiry} />
      </div>
    </>
  );
}
