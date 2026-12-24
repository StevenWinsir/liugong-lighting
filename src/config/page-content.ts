/**
 * 官网页面上的固定文案：六类成果的说明、合作流程、提交需求前的准备。
 * 都是待业主确认的建议稿。写作限制见 handoff 8.2、第 9 章：不用绝对化用语，不写无法证明的数字。
 */
import { businessDefaults, deliverableTypes } from "./business";

type DeliverableInfo = { name: string; summary: string; includes: readonly string[] };

export const deliverableInfo: Record<keyof typeof deliverableTypes, DeliverableInfo> = {
  rendering: {
    name: deliverableTypes.rendering,
    summary: "动工之前，先看到建筑亮灯后的样子。",
    includes: ["人眼高度的主视角", "远景与入口近景", "同一机位的日夜对比"],
  },
  model: {
    name: deliverableTypes.model,
    summary: "没有材质的白模，用来核对体块、灯位和投光角度。",
    includes: ["建筑体块与主要构件", "灯具位置", "剖切关系"],
  },
  fixture_layout: {
    name: deliverableTypes.fixture_layout,
    summary: "标明每一套灯具装在哪里、是什么型号、间距多少。",
    includes: ["平面与立面灯位", "灯具编号与图例", "标高和间距"],
  },
  detail: {
    name: deliverableTypes.detail,
    summary: "放大表达灯具如何固定、走线和防水。",
    includes: ["固定件与尺寸", "防水与走线做法", "检修方式"],
  },
  power_control: {
    name: deliverableTypes.power_control,
    summary: "说明电从哪里来、回路怎么分、灯光怎么控制。",
    includes: ["配电箱与回路编号", "电缆规格与敷设方式", "控制架构与场景表"],
  },
  calculation: {
    name: deliverableTypes.calculation,
    summary: "用计算结果核对亮度是否合适、用电是否合理。",
    includes: ["照度或亮度分布图", "功率密度", "对周边的影响说明"],
  },
};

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

/** 提交需求前可以先准备的资料。 */
export const inquiryPreparation = [
  "项目所在城市和建筑类型",
  "建筑立面图或平面图，没有的话提供现场照片",
  "希望亮灯的部位，以及喜欢或不喜欢的效果",
  "希望完成的时间和大致预算",
] as const;

/** 图纸旁的声明（handoff 9.6）。 */
export const drawingNotice = "版权所有，仅供展示，未经授权不得用于施工";
