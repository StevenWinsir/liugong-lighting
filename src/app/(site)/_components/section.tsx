import type { ReactNode } from "react";
import { cn } from "@/components/cn";
import { Container } from "@/components/layout/container";
import { Phrase } from "@/components/phrase";

export function Section({
  id,
  title,
  intro,
  alternate = false,
  className,
  children,
}: {
  id: string;
  title: string;
  intro?: string;
  /** 与相邻区块交替背景 */
  alternate?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn("py-16 md:py-24", alternate && "bg-surface", className)}
    >
      <Container>
        <h2 id={`${id}-title`} className="text-h2">
          <Phrase>{title}</Phrase>
        </h2>
        {intro ? <p className="mt-2 max-w-prose">{intro}</p> : null}
        <div className="mt-8 md:mt-10">{children}</div>
      </Container>
    </section>
  );
}
