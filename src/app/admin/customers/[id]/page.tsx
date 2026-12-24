import type { Metadata } from "next";
import { DateTime } from "@/components/business/date-time";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { routes } from "@/config/routes";
import { getCustomerRecord } from "@/modules/identity";
import { listCustomerInquiries } from "@/modules/inquiry";
import { Panel } from "../../../_components/panel";
import { orNotFound, pageId } from "../../../_data/not-found";
import { requireStaff } from "../../../_data/session";
import { InquiryTable } from "../../_components/inquiry-table";
import { CustomerForm } from "./customer-form";

export const metadata: Metadata = { title: "客户档案" };

export default async function CustomerPage({ params }: PageProps<"/admin/customers/[id]">) {
  const actor = await requireStaff("profile.manage");
  const customer = await orNotFound(getCustomerRecord(actor, await pageId(params)));
  const inquiries = await listCustomerInquiries(actor, customer);
  const name = customer.contactName || customer.email;
  return (
    <>
      <Breadcrumb items={[{ label: "客户", href: routes.adminCustomers }, { label: name }]} />
      <h1 className="mt-2 text-h1 break-words">{name}</h1>
      <p className="mt-1 break-all">
        登录邮箱 {customer.email}，<DateTime value={customer.createdAt} /> 建档
      </p>
      <div className="mt-6 grid grid-cols-1 gap-6">
        <div>
          <h2 className="mb-4 text-h3">
            历史询单
          </h2>
          {inquiries.length > 0 ? (
            <InquiryTable label="历史询单" items={inquiries} />
          ) : (
            <p>还没有提交过需求。</p>
          )}
        </div>
        <div className="max-w-3xl">
          <Panel title="档案">
            <CustomerForm customer={customer} />
          </Panel>
        </div>
      </div>
    </>
  );
}
