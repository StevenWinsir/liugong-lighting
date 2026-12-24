import Link from "next/link";
import { cn } from "../cn";
import { Picture, type ResponsiveImage } from "../picture";
import { Badge } from "../ui/badge";

type CaptionProps = {
  href: string;
  name: string;
  category: string;
  summary: string;
  /** 真实项目标“已交付”。设计作品不标注任何类型（handoff 9.1、9.3、R5-05） */
  delivered?: boolean;
  headingLevel?: "h2" | "h3";
};

export const workCardStyles =
  "group relative flex flex-col overflow-hidden rounded-card border border-border bg-background transition-colors hover:border-control";

/** 作品卡片。首页和列表共用。 */
export function WorkCard({
  image,
  sizes,
  priority,
  className,
  imageClassName,
  ...caption
}: CaptionProps & {
  image: ResponsiveImage;
  sizes: string;
  priority?: boolean;
  className?: string;
  imageClassName?: string;
}) {
  return (
    <article className={cn(workCardStyles, className)}>
      <div className={cn("relative aspect-3/2 overflow-hidden bg-inverse", imageClassName)}>
        <Picture
          image={image}
          alt={`${caption.name}夜景效果图`}
          sizes={sizes}
          priority={priority}
          className="absolute inset-0 size-full object-cover transition-transform group-hover:scale-102"
        />
      </div>
      <WorkCaption {...caption} />
    </article>
  );
}

/** 作品的文字部分，首套作品配滑块时单独使用。整张卡片可点击，读屏只读出作品名。 */
export function WorkCaption({
  href,
  name,
  category,
  summary,
  delivered = false,
  headingLevel: Heading = "h3",
}: CaptionProps) {
  return (
    <div className="p-5">
      <p className="flex min-h-6 items-center gap-2 text-sm text-muted">
        {category}
        {delivered ? <Badge tone="success">已交付</Badge> : null}
      </p>
      <Heading className="mt-1 text-h3">
        <Link
          href={href}
          className="underline-offset-4 after:absolute after:inset-0 after:rounded-card hover:underline"
        >
          {name}
        </Link>
      </Heading>
      <p className="mt-2 text-sm">{summary}</p>
    </div>
  );
}
