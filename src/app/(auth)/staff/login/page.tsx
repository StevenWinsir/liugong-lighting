import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/form/form-skeleton";
import { routes } from "@/config/routes";
import { safeReturnPath } from "@/modules/identity";
import { getCurrentActor } from "../../../_data/session";
import { StaffLoginForm } from "./staff-login-form";

export const metadata: Metadata = { title: "员工登录" };

export default function StaffLoginPage({ searchParams }: PageProps<"/staff/login">) {
  return (
    <>
      <h1 className="text-h2">员工登录</h1>
      <p className="mt-2">仅限工作室成员。账号由管理员创建，忘记密码请联系管理员重发链接。</p>
      <div className="mt-6">
        <Suspense fallback={<FormSkeleton />}>
          <Form searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/staff/login">, "searchParams">) {
  const next = safeReturnPath((await searchParams).next, routes.admin);
  const actor = await getCurrentActor();
  if (actor && actor.role !== "customer") redirect(next);
  return <StaffLoginForm next={next} />;
}
