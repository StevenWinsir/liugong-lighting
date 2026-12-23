import Image from "next/image";
import { brandAssets } from "@/config/site";
import { cn } from "../cn";

/** Logo。背景为深色时用 reversed 版本；横版高度不小于 24 像素，图形不小于 20 像素（handoff 6.3）。 */
export function Logo({
  variant = "horizontal",
  className,
}: {
  variant?: keyof typeof brandAssets;
  className?: string;
}) {
  const { alt, ...file } = brandAssets[variant];
  return (
    <Image
      {...file}
      alt={alt}
      unoptimized
      loading="eager"
      className={cn("h-8 w-auto", className)}
    />
  );
}
