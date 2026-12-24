import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { PortalShell } from "@/components/layout/portal-shell";
import { PageSkeleton, ShellSkeleton } from "@/components/layout/shell-skeleton";
import { portalNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { SignOutButton } from "../_components/sign-out-button";
import { requireCustomer } from "../_data/session";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

/** 第二道检查：布局确认角色。每个页面读数据时还会再查一次。 */
async function Shell({ children }: { children: ReactNode }) {
  const actor = await requireCustomer();
  return (
    <PortalShell
      homeHref={routes.home}
      navigation={portalNavigation}
      account={
        <div className="flex min-w-0 items-center gap-2">
          <span className="hidden truncate text-sm sm:block">{actor.email}</span>
          <SignOutButton />
        </div>
      }
    >
      <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
    </PortalShell>
  );
}
