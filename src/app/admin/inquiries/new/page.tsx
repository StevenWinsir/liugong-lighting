import type { Metadata } from "next";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { routes } from "@/config/routes";
import { requireStaff } from "../../../_data/session";
import { NewInquiryForm } from "../inquiry-fields";

export const metadata: Metadata = { title: "代客户录入" };

export default async function NewInquiryPage() {
  await requireStaff("inquiry.createForCustomer");
  return (
    <>
      <Breadcrumb
        items={[{ label: "询单", href: routes.adminInquiries }, { label: "代客户录入" }]}
      />
      <h1 className="mt-2 text-h1">代客户录入</h1>
      <p className="mt-2">
        客户打电话或加微信来的，录在这里。之后客户用同一个邮箱登录，也能看到这条需求。
      </p>
      <div className="mt-6 max-w-3xl rounded-card border border-border bg-background p-6">
        <NewInquiryForm />
      </div>
    </>
  );
}
