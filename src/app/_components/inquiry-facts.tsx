import {
  budgetRanges,
  buildingHeights,
  buildingTypes,
  projectAreas,
  serviceTypes,
} from "@/config/business";
import type { MyInquiry } from "@/modules/inquiry";

type Project = Pick<
  MyInquiry,
  | "projectName"
  | "buildingType"
  | "city"
  | "height"
  | "area"
  | "budgetRange"
  | "expectedDate"
  | "description"
  | "services"
>;

/** 询单的项目情况，客户门户和后台共用。没有填的写“未填写”。 */
export function InquiryFacts({ inquiry }: { inquiry: Project }) {
  const facts: [string, string | null | undefined][] = [
    ["所需服务", inquiry.services.map((service) => serviceTypes[service]).join("、")],
    ["建筑类型", buildingTypes[inquiry.buildingType]],
    ["所在城市", inquiry.city],
    ["项目名称", inquiry.projectName],
    ["建筑高度", inquiry.height && buildingHeights[inquiry.height]],
    ["建筑面积", inquiry.area && projectAreas[inquiry.area]],
    ["设计预算", inquiry.budgetRange && budgetRanges[inquiry.budgetRange]],
    ["希望完成的日期", inquiry.expectedDate],
  ];
  return (
    <>
      <FactList facts={facts} />
      <dl className="mt-4 border-t border-border pt-4">
        <dt className="text-sm">需求说明</dt>
        <dd className="mt-1 break-words whitespace-pre-line text-heading">
          {inquiry.description || "未填写"}
        </dd>
      </dl>
    </>
  );
}

export function FactList({ facts }: { facts: readonly (readonly [string, React.ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-x-8 gap-y-4">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-sm">{label}</dt>
          <dd className="mt-1 break-words text-heading">{value || "未填写"}</dd>
        </div>
      ))}
    </dl>
  );
}
