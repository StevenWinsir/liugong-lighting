import { processSteps } from "@/config/page-content";

/** 合作流程五步，每步标明客户要做什么。首页和流程页共用。 */
export function ProcessSteps() {
  return (
    <ol className="grid gap-x-6 gap-y-8 lg:grid-cols-5">
      {processSteps.map((step, index) => (
        <li key={step.title} className="border-t-2 border-heading pt-4">
          <h3 className="flex items-baseline gap-2 text-h3">
            <span aria-hidden className="text-link tabular-nums">
              {index + 1}
            </span>
            {step.title}
          </h3>
          <p className="mt-2 text-sm">{step.studio}</p>
          <p className="mt-3 text-sm text-heading">
            <span className="block text-muted">您要做的</span>
            {step.client}
          </p>
        </li>
      ))}
    </ol>
  );
}
