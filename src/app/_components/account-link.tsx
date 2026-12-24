import Link from "next/link";
import { Suspense } from "react";
import { routes } from "@/config/routes";
import { getCurrentActor } from "../_data/session";

const loginLink = { label: "登录", href: routes.login };

/**
 * 官网导航的登录区。读取登录状态会让所在区域变成动态，所以单独放进 Suspense：
 * 首页其余部分仍然是缓存的静态内容，先显示“登录”，确认身份后再替换（handoff 4.6）。
 */
export function AccountLink({ className }: { className?: string }) {
  return (
    <Suspense
      fallback={
        <Link href={loginLink.href} className={className}>
          {loginLink.label}
        </Link>
      }
    >
      <CurrentAccountLink className={className} />
    </Suspense>
  );
}

async function CurrentAccountLink({ className }: { className?: string }) {
  const actor = await getCurrentActor();
  const { label, href } = !actor
    ? loginLink
    : actor.role === "customer"
      ? { label: "我的门户", href: routes.portal }
      : { label: "工作室后台", href: routes.admin };
  return (
    <Link href={href} className={className}>
      {label}
    </Link>
  );
}
