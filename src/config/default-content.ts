/**
 * 服务项与常见问题的初始内容：首页直接使用，也作为基础种子数据写入数据库。
 * R5 起页面改读数据库，由管理员在后台维护，这里只用于首次写入。
 */
import { businessDefaults, serviceTypes } from "./business";

type Service = { slug: string; name: string; summary: string; receives: readonly string[] };

export const defaultServices: Record<keyof typeof serviceTypes, Service> = {
  concept_rendering: {
    slug: "concept-rendering",
    name: serviceTypes.concept_rendering,
    summary: "先定亮度层次和色温，再用效果图确认建筑夜间的样子。",
    receives: ["灯光设计思路说明", "主要视角夜景效果图", "平日与节假日的灯光模式"],
  },
  modeling: {
    slug: "modeling",
    name: serviceTypes.modeling,
    summary: "按图纸和现场照片建立建筑模型，在模型里推敲灯具位置。",
    receives: ["建筑三维模型", "灯具位置与投光方向", "关键部位剖切视图"],
  },
  construction_drawing: {
    slug: "construction-drawing",
    name: serviceTypes.construction_drawing,
    summary: "把方案细化到施工队可以照图安装的程度。",
    receives: ["平面与立面灯具布置图", "灯具安装节点大样", "配电与控制系统图", "设备材料表"],
  },
  calculation_commissioning: {
    slug: "calculation-commissioning",
    name: serviceTypes.calculation_commissioning,
    summary: "用计算核对亮度和用电，安装后配合现场调试。",
    receives: ["照度与亮度计算结果", "光污染控制说明", "现场调试配合"],
  },
};

const milestones = businessDefaults.paymentMilestones
  .map(({ name, percent }) => `${name} ${percent}%`)
  .join("、");

export const defaultFaqs = [
  {
    id: "pricing",
    title: "怎么收费？",
    content: `按建筑规模、成果范围和图纸深度报价，报价单会列明每一项。默认分${businessDefaults.paymentMilestones.length}次付款：${milestones}，也可以按项目约定。`,
  },
  {
    id: "duration",
    title: "需要多长时间？",
    content:
      "取决于建筑规模和需要的成果。报价单里会写明每个阶段的时间，资料越齐全，时间越容易确定。",
  },
  {
    id: "materials",
    title: "需要准备哪些资料？",
    content:
      "有建筑立面图或平面图最好，没有的话先发现场照片也可以。另外请告诉我们项目地点、希望亮灯的部位和大致预算。",
  },
  {
    id: "revisions",
    title: "可以修改几次？",
    content: `每项成果默认包含 ${businessDefaults.includedRevisions} 次修改。超出次数，或签约后改变设计范围，会先和您确认费用再动手。`,
  },
  {
    id: "on-site",
    title: "会到现场配合吗？",
    content:
      "可以。需要现场踏勘、施工交底或灯光调试的，请在需求里说明，我们会把时间和费用写进报价单。",
  },
] as const;
