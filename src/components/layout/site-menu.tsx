"use client";

import { Menu } from "lucide-react";
import { siteNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogTrigger, DrawerContent } from "../ui/dialog";
import { NavLink } from "./nav-link";

/** 手机和小平板上的菜单。 */
export function SiteMenu() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className="-mr-2 md:hidden">
          <Menu aria-hidden className="size-6" />
          <span className="sr-only">打开菜单</span>
        </Button>
      </DialogTrigger>
      <DrawerContent title="菜单" className="md:hidden">
        <nav aria-label="手机导航">
          <ul>
            {[...siteNavigation, { label: "登录", href: routes.login }].map((item) => (
              <li key={item.href} className="border-b border-border">
                <DialogClose asChild>
                  <NavLink
                    href={item.href}
                    className="flex min-h-14 items-center text-heading aria-[current=page]:text-link"
                  >
                    {item.label}
                  </NavLink>
                </DialogClose>
              </li>
            ))}
          </ul>
        </nav>
      </DrawerContent>
    </Dialog>
  );
}
