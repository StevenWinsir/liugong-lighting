"use client";

import { Menu } from "lucide-react";
import { useState, type ReactNode } from "react";
import { siteNavigation } from "@/config/navigation";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogTrigger, DrawerContent } from "../ui/dialog";
import { NavLink } from "./nav-link";

const itemStyles =
  "flex min-h-14 items-center text-heading aria-[current=page]:text-link";

/** 手机和小平板上的菜单。account 是登录或账户链接。 */
export function SiteMenu({ account }: { account: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className="-mr-2 md:hidden">
          <Menu aria-hidden className="size-6" />
          <span className="sr-only">打开菜单</span>
        </Button>
      </DialogTrigger>
      <DrawerContent title="菜单" className="md:hidden">
        <nav aria-label="手机导航">
          <ul>
            {siteNavigation.map((item) => (
              <li key={item.href} className="border-b border-border">
                <DialogClose asChild>
                  <NavLink href={item.href} className={itemStyles}>
                    {item.label}
                  </NavLink>
                </DialogClose>
              </li>
            ))}
            <li className="border-b border-border" onClick={() => setOpen(false)}>
              {account}
            </li>
          </ul>
        </nav>
      </DrawerContent>
    </Dialog>
  );
}
