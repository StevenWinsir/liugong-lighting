import { cn } from "../cn";
import { formatFen } from "./format-fen";

/** 金额：传入以“分”为单位的整数，等宽数字显示。 */
export function Money({ fen, className }: { fen: number; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap text-heading tabular-nums", className)}>
      {formatFen(fen)}
    </span>
  );
}
