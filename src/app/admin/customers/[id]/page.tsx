import type { Metadata } from "next";
import { DateTime } from "@/components/business/date-time";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { routes } from "@/config/routes";
import { getCustomerRecord } from "@/modules/identity";
import { listCustomerInquiries } from "@/modules/inquiry";
import { CloseAccount } from "../../../_components/close-account";
import { Panel } from "../../../_components/panel";
import { orNotFound, pageId } from "../../../_data/not-found";
import { requireStaff } from "../../../_data/session";
import { InquiryTable } from "../../_components/inquiry-table";
import { closeCustomerAction } from "./actions";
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
        <div className="max-w-3xl">
          <Panel title="代客户注销账号">
            <p className="mb-5">
              客户来电或来信要求注销时使用，请先核实是客户本人。联系资料和没有成交的需求会去除，合同、已接受的报价、收款和发票记录保留。还有没结束的项目时不能注销。
            </p>
            <CloseAccount
              customerId={customer.id}
              action={closeCustomerAction}
              back={{ label: "返回客户列表", href: routes.adminCustomers }}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}
