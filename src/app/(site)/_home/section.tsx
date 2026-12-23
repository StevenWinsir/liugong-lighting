import type { ReactNode } from "react";
import { Container } from "@/components/layout/container";
import { Phrase } from "@/components/phrase";
import { cn } from "@/components/cn";

export function Section({
  id,
  title,
  intro,
  alternate = false,
  children,
}: {
  id: string;
  title: string;
  intro: string;
  /** 与相邻区块交替背景 */
  alternate?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn("py-16 md:py-24", alternate && "bg-surface")}
    >
      <Container>
        <h2 id={`${id}-title`} className="text-h2">
          <Phrase>{title}</Phrase>
        </h2>
        <p className="mt-2 max-w-prose">{intro}</p>
        <div className="mt-8 md:mt-10">{children}</div>
      </Container>
    </section>
  );
}
