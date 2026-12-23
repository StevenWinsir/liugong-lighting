"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** 显示变量当前的实际值，直接读取浏览器中的结果，不在这里重复写一份。 */
export function TokenValue({ name }: { name: string }) {
  const value = useSyncExternalStore(
    subscribe,
    () => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    () => "",
  );
  return <code className="font-mono text-sm break-all">{value}</code>;
}
