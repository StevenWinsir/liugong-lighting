"use client";

import { useState, type ReactNode } from "react";
import { Button } from "../ui/button";
import { Dialog, DialogContent } from "../ui/dialog";

/** 微信内置浏览器不能保存文件，点击时说明怎么办，不让用户对着没有反应的页面等待（handoff 14.4）。 */
export function DownloadLink({
  href,
  name,
  children = "下载",
}: {
  href: string;
  name: string;
  children?: ReactNode;
}) {
  const [blocked, setBlocked] = useState(false);
  return (
    <>
      <Button asChild variant="ghost" className="px-3 text-sm">
        <a
          href={href}
          onClick={(event) => {
            if (!/MicroMessenger/i.test(navigator.userAgent)) return;
            event.preventDefault();
            setBlocked(true);
          }}
        >
          {children}
          <span className="sr-only">：{name}</span>
        </a>
      </Button>
      <Dialog open={blocked} onOpenChange={setBlocked}>
        <DialogContent title="请在浏览器中打开">
          <p>微信里不能保存文件。请点右上角“···”，选择“在浏览器打开”，登录后再下载。</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
