"use client";

import { Tabs as Primitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../cn";

export const Tabs = Primitive.Root;

/** 手机上排成网格，全部标签直接可见，不用横向滑动去找。 */
export function TabsList({ className, ...props }: ComponentProps<typeof Primitive.List>) {
  return (
    <Primitive.List
      className={cn("grid grid-cols-3 border-b border-border sm:flex sm:gap-2", className)}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof Primitive.Trigger>) {
  return (
    <Primitive.Trigger
      className={cn(
        "-mb-px min-h-11 border-b-2 border-transparent px-2 py-2 text-sm font-medium text-body transition-colors sm:px-4 sm:text-base",
        "focus-visible:-outline-offset-2 enabled:hover:text-heading disabled:cursor-not-allowed disabled:opacity-50",
        "data-[state=active]:border-accent data-[state=active]:text-heading",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof Primitive.Content>) {
  return <Primitive.Content className={cn("pt-6", className)} {...props} />;
}
