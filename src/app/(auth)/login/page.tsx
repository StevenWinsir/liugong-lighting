import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/form/form-skeleton";
import { routes } from "@/config/routes";
import { getCurrentActor } from "../../_data/session";
import { safeReturnPath } from "@/modules/identity";
import { CustomerLoginForm } from "./login-form";

export const metadata: Metadata = { title: "客户登录" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <h1 className="text-h2">客户登录</h1>
      <p className="mt-2">用邮箱接收验证码登录，无需密码。首次登录会自动创建账号。</p>
      <div className="mt-6">
        <Suspense fallback={<FormSkeleton />}>
          <Form searchParams={searchParams} />
        </Suspense>
      </div>
      <p className="mt-6 border-t border-border pt-4 text-sm">
        工作室成员请从
        <Link href={routes.staffLogin} className="text-link underline underline-offset-4">
          员工入口
        </Link>
        登录。
      </p>
    </>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const next = safeReturnPath((await searchParams).next, routes.portal);
  if ((await getCurrentActor())?.role === "customer") redirect(next);
  return <CustomerLoginForm next={next} />;
}
