import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AdminShell } from "@/components/layout/admin-shell";
import { PageSkeleton, ShellSkeleton } from "@/components/layout/shell-skeleton";
import { Button } from "@/components/ui/button";
import { adminNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { scopeOf } from "@/modules/identity";
import { SignOutButton } from "../_components/sign-out-button";
import { requireStaff } from "../_data/session";

export const metadata: Metadata = {
  title: { default: "工作室后台", template: "%s · 工作室后台" },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

/** 第二道检查：布局确认角色，导航只列有权限的栏目。每个页面和操作还会各自再查一次。 */
async function Shell({ children }: { children: ReactNode }) {
  const actor = await requireStaff();
  const navigation = adminNavigation.filter(({ ability }) => !ability || scopeOf(actor, ability));
  return (
    <AdminShell
      navigation={navigation}
      account={
        <div className="flex items-center gap-1">
          <span className="hidden px-2 text-sm sm:block">{actor.name}</span>
          {actor.twoFactorEnabled ? null : (
            <Button asChild variant="ghost" className="px-3">
              <Link href={routes.staffTwoFactor}>开启两步验证</Link>
            </Button>
          )}
          <SignOutButton />
        </div>
      }
    >
      <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
    </AdminShell>
  );
}
