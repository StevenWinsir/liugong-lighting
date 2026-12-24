"use client";

import {
  ChartNoAxesColumn,
  LayoutDashboard,
  FileText,
  FolderKanban,
  Files,
  Inbox,
  ListChecks,
  Menu,
  Newspaper,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import type { AdminNavIcon, AdminNavItem } from "@/config/navigation";
import { Logo } from "../brand/logo";
import { cn } from "../cn";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogTrigger, DrawerContent } from "../ui/dialog";
import { NavLink } from "./nav-link";
import { MAIN_ID, SkipLink } from "./skip-link";

const icons: Record<AdminNavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  reports: ChartNoAxesColumn,
  inquiries: Inbox,
  customers: Users,
  quotes: FileText,
  projects: FolderKanban,
  content: Newspaper,
  files: Files,
  payments: Wallet,
  members: UserCog,
  settings: Settings,
  jobs: ListChecks,
  audit: ShieldCheck,
};

const itemStyles =
  "flex min-h-11 items-center gap-3 rounded-control px-3 transition-colors hover:bg-inverse-raised hover:text-on-inverse aria-[current=page]:bg-inverse-raised aria-[current=page]:text-on-inverse";

/** 工作室后台框架：桌面为可折叠侧栏，窄屏改为抽屉。account 由 R3 接入登录状态后传入。 */
export function AdminShell({
  navigation,
  account,
  children,
}: {
  navigation: readonly AdminNavItem[];
  account?: ReactNode;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <div className="flex min-h-dvh bg-surface">
      <SkipLink />
      <aside
        className={cn(
          "surface-inverse sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto p-3 lg:flex",
          collapsed ? "w-17" : "w-60",
        )}
      >
        <div className="flex h-14 items-center px-2">
          {collapsed ? (
            <Logo variant="markReversed" className="h-7" />
          ) : (
            <Logo variant="horizontalReversed" className="h-8" />
          )}
        </div>
        <nav aria-label="后台导航" className="mt-2 grow">
          <ul className="grid gap-1">
            {navigation.map((item) => {
              const Icon = icons[item.icon];
              return (
                <li key={item.href}>
                  <NavLink
                    href={item.href}
                    exact={item.exact}
                    title={collapsed ? item.label : undefined}
                    className={itemStyles}
                  >
                    <Icon aria-hidden className="size-5 shrink-0" />
                    <span className={collapsed ? "sr-only" : undefined}>{item.label}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
          className={cn(itemStyles, "mt-4")}
        >
          <Toggle aria-hidden className="size-5 shrink-0" />
          <span className={collapsed ? "sr-only" : undefined}>
            {collapsed ? "展开侧栏" : "收起侧栏"}
          </span>
        </button>
      </aside>

      <div className="flex min-w-0 grow flex-col">
        <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b border-border bg-background px-4 lg:px-6">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" className="-ml-2 lg:hidden">
                <Menu aria-hidden className="size-6" />
                <span className="sr-only">打开菜单</span>
              </Button>
            </DialogTrigger>
            <DrawerContent title="后台菜单" side="left" className="lg:hidden">
              <nav aria-label="后台导航">
                <ul className="grid gap-1">
                  {navigation.map((item) => {
                    const Icon = icons[item.icon];
                    return (
                      <li key={item.href}>
                        <DialogClose asChild>
                          <NavLink
                            href={item.href}
                            exact={item.exact}
                            className="flex min-h-11 items-center gap-3 rounded-control px-3 text-body hover:bg-hover aria-[current=page]:bg-hover aria-[current=page]:font-medium aria-[current=page]:text-heading"
                          >
                            <Icon aria-hidden className="size-5 shrink-0" />
                            {item.label}
                          </NavLink>
                        </DialogClose>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            </DrawerContent>
          </Dialog>
          <Logo className="h-7 lg:hidden" />
          <div className="ml-auto">{account}</div>
        </header>
        <main id={MAIN_ID} tabIndex={-1} className="grow p-4 outline-none lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
