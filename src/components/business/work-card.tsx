import Image from "next/image";
import Link from "next/link";
import { cn } from "../cn";

/** 作品卡片。首页和列表共用，不显示作品类型（handoff 9.1、R5-05）。 */
export function WorkCard({
  href,
  name,
  category,
  summary,
  image,
  sizes,
  className,
}: {
  href: string;
  name: string;
  category: string;
  summary: string;
  image: string;
  sizes: string;
  className?: string;
}) {
  return (
    <article
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-card border border-border bg-background transition-colors hover:border-control",
        className,
      )}
    >
      <div className="relative aspect-3/2 overflow-hidden bg-inverse">
        <Image
          src={image}
          alt={`${name}夜景效果图`}
          fill
          sizes={sizes}
          className="object-cover transition-transform group-hover:scale-102"
        />
      </div>
      <WorkCaption href={href} name={name} category={category} summary={summary} />
    </article>
  );
}

/** 作品的文字部分，首套作品配滑块时单独使用。整张卡片可点击，读屏只读出作品名。 */
export function WorkCaption({
  href,
  name,
  category,
  summary,
}: {
  href: string;
  name: string;
  category: string;
  summary: string;
}) {
  return (
    <div className="p-5">
      <p className="text-sm text-muted">{category}</p>
      <h3 className="mt-1 text-h3">
        <Link
          href={href}
          className="underline-offset-4 after:absolute after:inset-0 after:rounded-card hover:underline"
        >
          {name}
        </Link>
      </h3>
      <p className="mt-2 text-sm">{summary}</p>
    </div>
  );
}
