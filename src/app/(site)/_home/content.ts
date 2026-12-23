/**
 * 首页的静态内容（R2 视觉稿）。R5 改为读取数据库，字段结构保持不变。
 * 文案是待业主确认的建议稿；图片都是占位图，位于 public/placeholder，不得进入正式环境。
 * 写作限制见 handoff 8.2、第 9 章：不用绝对化用语，不写无法证明的数字，不标注作品类型。
 */
import { buildingTypes, businessDefaults, deliverableTypes } from "@/config/business";
import { routes } from "@/config/routes";

export const heroImage = "/placeholder/hero.jpg";

type Deliverable = {
  name: string;
  summary: string;
  includes: readonly string[];
  image: { src: string; alt: string };
};

export const deliverables: Record<keyof typeof deliverableTypes, Deliverable> = {
  rendering: {
    name: deliverableTypes.rendering,
    summary: "动工之前，先看到建筑亮灯后的样子。",
    includes: ["人眼高度的主视角", "远景与入口近景", "同一机位的日夜对比"],
    image: { src: "/placeholder/hotel-night.jpg", alt: "建筑夜景效果图" },
  },
  model: {
    name: deliverableTypes.model,
    summary: "没有材质的白模，用来核对体块、灯位和投光角度。",
    includes: ["建筑体块与主要构件", "灯具位置", "剖切关系"],
    image: { src: "/placeholder/deliverable-model.jpg", alt: "建筑白模" },
  },
  fixture_layout: {
    name: deliverableTypes.fixture_layout,
    summary: "标明每一套灯具装在哪里、是什么型号、间距多少。",
    includes: ["平面与立面灯位", "灯具编号与图例", "标高和间距"],
    image: { src: "/placeholder/deliverable-layout.svg", alt: "立面灯具布置图" },
  },
  detail: {
    name: deliverableTypes.detail,
    summary: "放大表达灯具如何固定、走线和防水。",
    includes: ["固定件与尺寸", "防水与走线做法", "检修方式"],
    image: { src: "/placeholder/deliverable-detail.svg", alt: "灯具安装节点大样图" },
  },
  power_control: {
    name: deliverableTypes.power_control,
    summary: "说明电从哪里来、回路怎么分、灯光怎么控制。",
    includes: ["配电箱与回路编号", "电缆规格与敷设方式", "控制架构与场景表"],
    image: { src: "/placeholder/deliverable-power.svg", alt: "配电与控制系统图" },
  },
  calculation: {
    name: deliverableTypes.calculation,
    summary: "用计算结果核对亮度是否合适、用电是否合理。",
    includes: ["照度或亮度分布图", "功率密度", "对周边的影响说明"],
    image: { src: "/placeholder/deliverable-calculation.jpg", alt: "墙面照度分布图" },
  },
};

type Work = {
  slug: string;
  name: string;
  category: string;
  summary: string;
  image: string;
};

export const featuredWork: Work & { dayImage: string } = {
  slug: "waterfront-resort-hotel",
  name: "滨水度假酒店",
  category: buildingTypes.hotel,
  summary: "低色温为主，竖向石材洗墙，檐口线性勾勒，水面倒影作为第二立面。",
  image: "/placeholder/hotel-night.jpg",
  dayImage: "/placeholder/hotel-day.jpg",
};

export const works: readonly Work[] = [
  {
    slug: "civic-cultural-hall",
    name: "市政文化场馆",
    category: buildingTypes.cultural,
    summary: "突出屋面形体，基座稳重，广场与建筑亮度分级。",
    image: "/placeholder/cultural-night.jpg",
  },
  {
    slug: "corporate-headquarters",
    name: "企业总部办公楼",
    category: buildingTypes.office,
    summary: "静态白光沿竖向线条由下至上渐弱，塔冠作为视觉焦点。",
    image: "/placeholder/office-night.jpg",
  },
  {
    slug: "city-landscape-bridge",
    name: "城市景观桥",
    category: buildingTypes.bridge,
    summary: "投光表现拱肋结构，栏杆低位照明兼顾人行。",
    image: "/placeholder/bridge-night.jpg",
  },
  {
    slug: "urban-commercial-complex",
    name: "城市商业综合体",
    category: buildingTypes.commercial,
    summary: "塔楼克制，裙房活跃，入口重点照明。",
    image: "/placeholder/commercial-night.jpg",
  },
  {
    slug: "traditional-shopping-street",
    name: "仿古商业街区",
    category: buildingTypes.historic_district,
    summary: "瓦面月光、檐下暖光、墙面掠射，三个层次。",
    image: "/placeholder/street-night.jpg",
  },
];

/** 合作流程，每步标明客户要做什么。 */
export const processSteps = [
  {
    title: "提交需求",
    studio: `收到后 ${businessDefaults.responseCommitment}。`,
    client: "填写项目情况，上传图纸或现场照片",
  },
  {
    title: "评估报价",
    studio: "确认范围和深度，给出分项报价单。",
    client: "核对成果清单和价格",
  },
  {
    title: "签约启动",
    studio: "约定成果、时间和付款节点。",
    client: "签订合同，支付首期款",
  },
  {
    title: "设计与确认",
    studio: "先出方案，确认后再画施工图。",
    client: "在线查看成果，提出修改意见",
  },
  {
    title: "交付与配合",
    studio: "交付成果文件，配合安装和调试。",
    client: "确认成果，安排施工",
  },
] as const;

export const workHref = (slug: string) => `${routes.works}/${slug}`;
export const serviceHref = (slug: string) => `${routes.services}/${slug}`;
