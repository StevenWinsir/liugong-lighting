import type { Metadata } from "next";
import { getMyInvoiceProfile } from "@/modules/finance";
import { getCustomerProfile } from "@/modules/identity";
import { requireCustomer } from "../../_data/session";
import { EmailForm } from "./email-form";
import { InvoiceForm } from "./invoice-form";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "账户" };

export default async function AccountPage() {
  const actor = await requireCustomer();
  const [profile, invoiceProfile] = await Promise.all([
    getCustomerProfile(actor, actor.userId),
    getMyInvoiceProfile(actor),
  ]);
  return (
    <>
      <h1 className="text-h1">账户</h1>
      <div className="mt-6 grid max-w-2xl gap-6">
        <section className="rounded-card border border-border bg-background p-6">
          <h2 className="text-h3">联系资料</h2>
          <p className="mt-1">方便我们与您沟通项目，全部选填。</p>
          <ProfileForm profile={profile} />
        </section>
        <section className="rounded-card border border-border bg-background p-6">
          <h2 className="text-h3">登录邮箱</h2>
          <EmailForm currentEmail={actor.email} />
        </section>
        <section className="rounded-card border border-border bg-background p-6">
          <h2 className="text-h3">开票信息</h2>
          <p className="mt-1">需要发票时填写，我们开票时会用到。</p>
          <InvoiceForm profile={invoiceProfile} />
        </section>
      </div>
    </>
  );
}
