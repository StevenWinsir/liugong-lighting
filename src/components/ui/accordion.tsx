"use client";

import { ChevronDown } from "lucide-react";
import { Accordion as Primitive } from "radix-ui";
import type { ReactNode } from "react";

/** 折叠面板，可同时展开多项。 */
export function Accordion({
  items,
  headingLevel: Heading = "h3",
}: {
  items: ReadonlyArray<{ id: string; title: string; content: ReactNode; disabled?: boolean }>;
  headingLevel?: "h2" | "h3" | "h4";
}) {
  return (
    <Primitive.Root type="multiple" className="border-t border-border">
      {items.map((item) => (
        <Primitive.Item
          key={item.id}
          value={item.id}
          disabled={item.disabled}
          className="border-b border-border"
        >
          <Primitive.Header asChild>
            <Heading>
              <Primitive.Trigger className="group flex min-h-14 w-full items-center justify-between gap-4 py-4 text-left text-base font-medium text-heading transition-colors enabled:hover:text-link disabled:cursor-not-allowed disabled:opacity-50">
                {item.title}
                <ChevronDown
                  aria-hidden
                  className="size-5 shrink-0 text-muted transition-transform group-data-[state=open]:rotate-180"
                />
              </Primitive.Trigger>
            </Heading>
          </Primitive.Header>
          <Primitive.Content className="overflow-hidden data-[state=closed]:animate-collapse data-[state=open]:animate-expand">
            <div className="max-w-prose pb-5">{item.content}</div>
          </Primitive.Content>
        </Primitive.Item>
      ))}
    </Primitive.Root>
  );
}
