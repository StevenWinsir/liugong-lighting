"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** 页面脚本是否就绪。就绪前禁用按钮，避免点了没有反应，或浏览器用默认方式提交表单。 */
export const useReady = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
