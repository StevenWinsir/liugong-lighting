import { Check, Clock, FileText, Target } from "lucide-react";
import type { ReactNode } from "react";
import { RichText } from "@/components/rich-text";

type Content = {
  body: string;
  receives: readonly string[];
  suitableFor: readonly string[];
  materials: readonly string[];
  duration: string;
};

/** 服务项正文，官网详情页和后台预览共用。 */
export function ServiceArticle({ service }: { service: Content }) {
  const { body, receives, suitableFor, materials, duration } = service;
  return (
    <>
      {body ? <RichText>{body}</RichText> : null}
      <div className="mt-10 grid gap-4 md:grid-cols-2 lg:gap-6">
        <Points icon={<Check aria-hidden />} title="您会拿到" items={receives} />
        <Points icon={<Target aria-hidden />} title="适合这些情况" items={suitableFor} />
        <Points icon={<FileText aria-hidden />} title="需要您准备的资料" items={materials} />
        {duration ? (
          <Panel icon={<Clock aria-hidden />} title="需要多长时间">
            <p>{duration}</p>
          </Panel>
        ) : null}
      </div>
    </>
  );
}

function Panel({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-card border border-border p-6">
      <h2 className="flex items-center gap-3 text-h3 [&>svg]:size-6 [&>svg]:shrink-0 [&>svg]:text-link">
        {icon}
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Points({ items, ...panel }: { icon: ReactNode; title: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <Panel {...panel}>
      <ul className="grid list-disc gap-2 pl-5 marker:text-muted">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </Panel>
  );
}
