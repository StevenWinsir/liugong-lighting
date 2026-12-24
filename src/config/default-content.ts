/**
 * 服务项与常见问题的初始内容：首页直接使用，也作为基础种子数据写入数据库。
 * R5 起页面改读数据库，由管理员在后台维护，这里只用于首次写入。
 */
import { businessDefaults, serviceTypes } from "./business";

type Service = {
  slug: string;
  name: string;
  summary: string;
  body: string;
  receives: readonly string[];
  /** 适用情况 */
  suitableFor: readonly string[];
  /** 所需资料 */
  materials: readonly string[];
  /** 常见周期。没有可以公开承诺的天数，只写由什么决定，具体天数由工作室定稿时补充 */
  duration: string;
};

export const defaultServices: Record<keyof typeof serviceTypes, Service> = {
  concept_rendering: {
    slug: "concept-rendering",
    name: serviceTypes.concept_rendering,
    summary: "先定亮度层次和色温，再用效果图确认建筑夜间的样子。",
    body: "先看建筑的形体、材质和主要观看方向，确定哪里要亮、哪里要暗，再选手法和色温。思路确认后制作效果图，您看到的画面就是后续施工图的依据。",
    receives: ["灯光设计思路说明", "主要视角夜景效果图", "平日与节假日的灯光模式"],
    suitableFor: [
      "准备做夜景照明，还没有方向",
      "需要效果图向业主汇报或内部决策",
      "已有方案，想比较另一种做法",
    ],
    materials: ["建筑立面图，没有的话提供现场照片", "主要观看位置", "喜欢或不喜欢的参考图"],
    duration: "由建筑规模和效果图张数决定。报价单会分别写明方案和效果图的完成日期。",
  },
  modeling: {
    slug: "modeling",
    name: serviceTypes.modeling,
    summary: "按图纸和现场照片建立建筑模型，在模型里推敲灯具位置。",
    body: "模型用来推敲灯具装在哪里、光从哪个方向打，也用来检查灯具白天是否显眼、会不会照进室内。模型的精细程度按用途确定，不需要的部位不做，避免多花钱。",
    receives: ["建筑三维模型", "灯具位置与投光方向", "关键部位剖切视图"],
    suitableFor: [
      "造型复杂，在平面图上看不清灯位",
      "只有图纸或照片，需要先还原建筑",
      "需要模型用于渲染或照明计算",
    ],
    materials: ["建筑平面图、立面图、剖面图", "已有的模型文件", "幕墙或构件的节点图"],
    duration: "由建筑体量、构件复杂程度和已有图纸决定。报价单会写明模型的完成日期。",
  },
  construction_drawing: {
    slug: "construction-drawing",
    name: serviceTypes.construction_drawing,
    summary: "把方案细化到施工队可以照图安装的程度。",
    body: "把每一套灯具的位置、型号、固定方法、走线和控制都落到图上，让施工队照图安装、采购照表备货。图纸中的灯具编号和数量会与设备材料表逐项核对。",
    receives: ["平面与立面灯具布置图", "灯具安装节点大样", "配电与控制系统图", "设备材料表"],
    suitableFor: [
      "方案已经确定，准备招标或施工",
      "已有效果图，但缺少能施工的图纸",
      "现场条件有变化，需要调整原来的图纸",
    ],
    materials: ["确认过的效果图或方案", "建筑、结构和幕墙图纸", "可用的电源位置和容量"],
    duration: "由图纸数量和深度决定。报价单会列出图纸清单和各部分的完成日期。",
  },
  calculation_commissioning: {
    slug: "calculation-commissioning",
    name: serviceTypes.calculation_commissioning,
    summary: "用计算核对亮度和用电，安装后配合现场调试。",
    body: "计算用来回答两个问题：亮度合不合适，用电合不合理。灯具安装后，按设计的角度和场景配合现场调试，让实际效果接近效果图。",
    receives: ["照度与亮度计算结果", "光污染控制说明", "现场调试配合"],
    suitableFor: [
      "报审时需要提供计算结果",
      "担心太亮、太暗或影响周边住户",
      "灯具已经装好，需要调整角度和场景",
    ],
    materials: ["灯具参数或配光文件", "灯具布置图", "调试时现场联系人和可以施工的时间"],
    duration: "计算由灯具数量和计算范围决定；现场调试按约定的日期进行，通常安排在天黑以后。",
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
