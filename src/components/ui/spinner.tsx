import { LoaderCircle } from "lucide-react";
import { cn } from "../cn";

/** 只是图形，加载状态的文字由使用它的组件提供。 */
export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle aria-hidden className={cn("size-5 shrink-0 animate-spin", className)} />;
}
