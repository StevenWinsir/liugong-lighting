import { Check } from "lucide-react";
import Image from "next/image";

/** 成果类型：左侧看图，右侧说明这类成果包含什么。 */
export function DeliverablePanel({
  name,
  summary,
  includes,
  image,
}: {
  name: string;
  summary: string;
  includes: readonly string[];
  image: { src: string; alt: string };
}) {
  return (
    <div className="grid items-center gap-6 lg:grid-cols-[3fr_2fr] lg:gap-12">
      <div className="relative aspect-3/2 overflow-hidden rounded-card border border-border bg-background">
        <Image
          src={image.src}
          alt={image.alt}
          fill
          sizes="(min-width: 1280px) 696px, (min-width: 1024px) 56vw, 100vw"
          className="object-cover"
        />
      </div>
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
