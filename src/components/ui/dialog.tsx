"use client";

import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../cn";
import { Button } from "./button";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export const overlayStyles =
  "fixed inset-0 z-50 bg-scrim data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in";

export const dialogPanelStyles = cn(
  "fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2",
  "overflow-y-auto rounded-card bg-background p-6 shadow-overlay",
  "data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in",
);

type PanelProps = Omit<ComponentProps<typeof Primitive.Content>, "title"> & {
  title: string;
  description?: ReactNode;
};

function Header({ title, description }: Pick<PanelProps, "title" | "description">) {
  return (
    <div className="pr-11">
      <Primitive.Title className="text-h3">{title}</Primitive.Title>
      {description ? (
        <Primitive.Description className="mt-2 text-sm">{description}</Primitive.Description>
      ) : null}
    </div>
  );
}

function CloseButton() {
  return (
    <Primitive.Close asChild>
      <Button variant="ghost" size="icon" className="absolute top-3 right-3">
        <X aria-hidden className="size-5" />
        <span className="sr-only">关闭</span>
      </Button>
    </Primitive.Close>
  );
}

/** 没有说明文字时明确告诉读屏“无描述”，避免指向不存在的元素。 */
const describe = (description: ReactNode) => (description ? {} : { "aria-describedby": undefined });

export function DialogContent({ title, description, className, children, ...props }: PanelProps) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className={overlayStyles} />
      <Primitive.Content
        className={cn(dialogPanelStyles, className)}
        {...describe(description)}
        {...props}
      >
        <Header title={title} description={description} />
        <div className="mt-4">{children}</div>
        <CloseButton />
      </Primitive.Content>
    </Primitive.Portal>
  );
}

/** 抽屉：从侧边滑出，手机菜单和后台侧栏也用它。 */
export function DrawerContent({
  title,
  description,
  side = "right",
  className,
  children,
  ...props
}: PanelProps & { side?: "left" | "right" }) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className={overlayStyles} />
      <Primitive.Content
        className={cn(
          "fixed inset-y-0 z-50 flex w-80 max-w-[calc(100%-3rem)] flex-col overflow-y-auto bg-background p-6 shadow-overlay",
          side === "right"
            ? "right-0 data-[state=closed]:animate-slide-out-right data-[state=open]:animate-slide-in-right"
            : "left-0 data-[state=closed]:animate-slide-out-left data-[state=open]:animate-slide-in-left",
          className,
        )}
        {...describe(description)}
        {...props}
      >
        <Header title={title} description={description} />
        <div className="mt-4 flex grow flex-col">{children}</div>
        <CloseButton />
      </Primitive.Content>
    </Primitive.Portal>
  );
}
