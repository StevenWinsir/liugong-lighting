import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/form/form-skeleton";
import { SignOutButton } from "@/app/_components/sign-out-button";
import { loginHref, routes } from "@/config/routes";
import { getCurrentActor } from "../../../_data/session";
import { TwoFactorSetup } from "./two-factor-setup";

export const metadata: Metadata = { title: "开启两步验证" };

export default function TwoFactorPage() {
  return (
    <>
      <h1 className="text-h2">开启两步验证</h1>
      <div className="mt-2">
        <Suspense fallback={<FormSkeleton />}>
          <Content />
        </Suspense>
      </div>
    </>
  );
}

async function Content() {
  const actor = await getCurrentActor();
  if (!actor || actor.role === "customer") {
    redirect(loginHref(routes.staffLogin, routes.admin));
  }
  if (actor.twoFactorEnabled) redirect(routes.admin);
  return (
    <>
      <p>
        登录时除了密码，还要输入手机验证器显示的 6 位数字，密码泄露也进不来。
        {actor.role === "admin" ? "管理员必须开启后才能进入后台。" : null}
      </p>
      <TwoFactorSetup />
      <div className="mt-6 flex items-center justify-between gap-2 border-t border-border pt-4 text-sm">
        <span className="min-w-0 wrap-anywhere">当前账号：{actor.email}</span>
        <SignOutButton />
      </div>
    </>
  );
}
