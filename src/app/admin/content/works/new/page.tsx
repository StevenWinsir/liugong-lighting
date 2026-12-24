import type { Metadata } from "next";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { routes } from "@/config/routes";
import { requireStaff } from "../../../../_data/session";
import { WorkInfoForm } from "../info-form";

export const metadata: Metadata = { title: "新增作品" };

export default async function NewWorkPage() {
  await requireStaff("content.manage");
  return (
    <>
      <Breadcrumb items={[{ label: "作品", href: routes.adminContent }, { label: "新增作品" }]} />
      <h1 className="mt-2 text-h1">新增作品</h1>
      <p className="mt-2">先填资料，保存后再上传图片、评分、登记授权。发布之前官网上看不到。</p>
      <div className="mt-6 max-w-4xl rounded-card border border-border bg-background p-5 md:p-6">
        <WorkInfoForm work={null} />
      </div>
    </>
  );
}
