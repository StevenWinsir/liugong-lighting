import { Check } from "lucide-react";
import { cn } from "../cn";
import { Picture, type ResponsiveImage } from "../picture";

/** 成果类型：左侧看图，右侧说明这类成果包含什么。还没有图片时只显示文字。 */
export function DeliverablePanel({
  name,
  summary,
  includes,
  image,
}: {
  name: string;
  summary: string;
  includes: readonly string[];
  image?: ResponsiveImage & { alt: string };
}) {
  return (
    <div className={cn("grid items-center gap-6 lg:gap-12", image && "lg:grid-cols-[3fr_2fr]")}>
      {image ? (
        <div className="aspect-3/2 overflow-hidden rounded-card border border-border bg-background">
          <Picture
            image={image}
            alt={image.alt}
            sizes="(min-width: 1280px) 696px, (min-width: 1024px) 56vw, 100vw"
            className="size-full object-cover"
          />
        </div>
      ) : null}
      <div>
        <h3 className="text-h3">{name}</h3>
        <p className="mt-2">{summary}</p>
        <ul className="mt-4 grid gap-2">
          {includes.map((item) => (
            <li key={item} className="flex gap-2 text-heading">
              <Check aria-hidden className="mt-1 size-5 shrink-0 text-link" />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
