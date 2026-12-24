/** 业务枚举及中文名。键写入数据库，发布后不可改名；中文名可以改。 */

/** 四项承办业务，见 handoff 8.2。 */
export const serviceTypes = {
  concept_rendering: "灯光方案与效果图",
  modeling: "三维建模",
  construction_drawing: "施工图深化",
  calculation_commissioning: "照度计算与现场调试",
} as const;

/** 取自首批六套作品覆盖的建筑类型（handoff 9.4）。 */
export const buildingTypes = {
  hotel: "酒店",
  commercial: "商业综合体",
  office: "办公楼",
  bridge: "桥梁",
  historic_district: "仿古街区",
  cultural: "文化场馆",
  other: "其他",
} as const;

/** 六类交付成果，见 handoff 8.2。 */
export const deliverableTypes = {
  rendering: "效果图",
  model: "模型",
  fixture_layout: "灯具布置图",
  detail: "节点大样",
  power_control: "配电与控制图",
  calculation: "照度计算",
} as const;

/**
 * 按图纸处理的成果：线条细、文字小，用无损或高质量压缩并保留大尺寸，供放大查看（handoff R5-04）。
 * 其余按照片处理。
 */
export const drawingTypes: readonly (keyof typeof deliverableTypes)[] = [
  "fixture_layout",
  "detail",
  "power_control",
  "calculation",
];

/** 素材长边低于这个像素数时，录入时提醒（效果图见 handoff 9.7；图纸低于此值，放大后标注看不清）。 */
export const assetMinLongSide = { rendering: 3840, drawing: 4000 } as const;

/** 素材在页面上的固定位置，每个作品每种最多一张。没有指定的只进成果图集。 */
export const assetPlacements = {
  cover: "主效果图",
  cover_day: "同一机位的白天",
  home_hero: "首页首屏大图",
} as const;

/** 首页作品区，见 handoff 8.2、9.3。 */
export const homeWorks = {
  /** 每组最多展示几套 */
  maxPerGroup: 6,
  /** 真实项目达到这个数量，拆成“已交付项目”和“更多作品”两组 */
  splitFrom: 3,
} as const;

export const workTypes = {
  real_project: "真实项目",
  design_work: "设计作品",
} as const;

/** 作品评分表的七项（handoff 9.10），每项 0 至 5 分，任一项低于及格分不得发布。 */
export const workScoreItems = {
  rendering: "效果图质感",
  logic: "设计逻辑",
  drawings: "图纸深度",
  consistency: "数据一致",
  standards: "规范性",
  layout: "版式",
  legal: "合规",
} as const;
export const workScoreRange = { min: 0, max: 5, passing: 4 } as const;

/** 客户类型与来源。handoff 没有给出清单，为待业主确认的默认值。 */
export const customerTypes = {
  owner: "业主、开发商",
  contractor: "总包、施工单位",
  design_firm: "设计单位",
  other: "其他",
} as const;
export const customerSources = {
  website: "官网注册",
  referral: "熟人介绍",
  staff_entry: "客服录入",
  other: "其他",
} as const;

export const inquiryAttachmentTypes = {
  site_photo: "现场照片",
  drawing: "建筑图纸",
  reference: "参考图",
  other: "其他",
} as const;

/**
 * 预算区间。handoff 没有给出分档，下面是待业主确认的默认值，
 * 询单功能在 R6 才使用，届时以业主确认的为准。
 */
export const budgetRanges = {
  under_10k: "1 万元以下",
  from_10k_to_50k: "1 万至 5 万元",
  from_50k_to_200k: "5 万至 20 万元",
  over_200k: "20 万元以上",
  undecided: "暂不确定",
} as const;

/** 业务编号前缀，见 handoff 4.7。 */
export const documentPrefixes = { inquiry: "XD", quote: "BJ", project: "XM" } as const;

/** 待确认业务规则的默认值，见 handoff 22.2。 */
export const businessDefaults = {
  /** D2 付款节点，百分比合计 100 */
  paymentMilestones: [
    { name: "签约", percent: 40 },
    { name: "方案确认", percent: 30 },
    { name: "交付前", percent: 30 },
  ],
  /** D3 每项成果包含的修改次数 */
  includedRevisions: 3,
  /** D5 报价有效天数 */
  quoteValidDays: 15,
  /** D6 对外承诺的答复时间 */
  responseCommitment: "1 个工作日内联系您",
  /** D7 完结后客户可下载月数 */
  downloadRetentionMonths: 12,
  /** D8 未成交询单个人信息保留月数 */
  lostInquiryRetentionMonths: 24,
} as const;

/** 列表分页，见 handoff 4.4。 */
export const pagination = { defaultPageSize: 20, maxPageSize: 100 } as const;
