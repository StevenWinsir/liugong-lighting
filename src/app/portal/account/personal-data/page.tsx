import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { businessDefaults } from "@/config/business";
import { routes } from "@/config/routes";
import { CloseAccount } from "../../../_components/close-account";
import { Panel } from "../../../_components/panel";
import { requireCustomer } from "../../../_data/session";
import { closeAccountAction } from "./actions";

export const metadata: Metadata = { title: "个人信息" };

/** 查询、更正、下载副本和注销（R8-07、handoff 16.2）。 */
export default async function PersonalDataPage() {
  const actor = await requireCustomer();
  return (
    <>
      <Breadcrumb items={[{ label: "账户", href: routes.portalAccount }, { label: "个人信息" }]} />
      <h1 className="mt-2 text-h1">个人信息</h1>
      <div className="mt-6 grid max-w-2xl gap-6">
        <Panel title="我们保存了什么">
          <ul className="grid list-disc gap-2 pl-5">
            <li>登录邮箱，以及您填写的联系资料和开票信息，可以在“账户”页查看和更正。</li>
            <li>您提交的需求和上传的资料，在“我的需求”里查看。</li>
            <li>报价、合同、付款、发票和成果，在“报价”和“项目”里查看。</li>
            <li>访问时间、IP 地址和文件下载记录，用于保障安全。</li>
          </ul>
          <p className="mt-4">
            没有成交的需求，{businessDefaults.lostInquiryRetentionMonths} 个月后自动去除个人信息。详细说明见
            <Link href={routes.privacy} className="text-link underline underline-offset-4">
              隐私政策
            </Link>
            。
          </p>
        </Panel>
        <Panel title="下载副本">
          <p>把您填写的资料、需求和留言导出成一个 Excel 文件。</p>
          <Button asChild variant="secondary" className="mt-4">
            <a href={routes.personalData} download>
              <Download aria-hidden className="size-5" />
              下载我的个人信息
            </a>
          </Button>
        </Panel>
        <Panel title="注销账号">
          <ul className="mb-5 grid list-disc gap-2 pl-5">
            <li>联系资料、开票信息、没有成交的需求和上传的资料会去除，所有设备退出登录。</li>
            <li>已经签约项目的合同、报价、收款和发票，按法律要求保存，期满后删除。</li>
            <li>注销后不能再查看和下载成果，请先下载需要的文件。</li>
            <li>还有没结束的项目时不能注销。</li>
          </ul>
          <CloseAccount
            customerId={actor.userId}
            action={closeAccountAction}
            back={{ label: "返回首页", href: routes.home }}
          />
        </Panel>
      </div>
    </>
  );
}
