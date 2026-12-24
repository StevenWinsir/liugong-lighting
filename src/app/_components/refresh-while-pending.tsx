"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const EVERY_MS = 4_000;
/** 约五分钟。还没有好就不再问，避免一直开着的页面反复请求 */
const TIMES = 75;

/** 页面上有内容正在后台生成时，自动取最新的。生成好以后页面不再放这个组件，随之停止。 */
export function RefreshWhilePending() {
  const router = useRouter();
  useEffect(() => {
    let left = TIMES;
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) clearInterval(timer);
      // 切到别的标签页时不请求
      if (document.visibilityState === "visible") router.refresh();
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
