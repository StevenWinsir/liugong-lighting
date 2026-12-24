import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRichText } from "@/components/rich-text";
import { crawlRules } from "@/config/crawling";
import { defaultFaqs, defaultServices } from "@/config/default-content";
import { defaultAbout, draftPrivacyPolicy, draftTerms } from "@/config/legal-content";
import { deliverableInfo, inquiryPreparation, processSteps } from "@/config/page-content";
import { site } from "@/config/site";
import { siteSettingDefinitions } from "@/config/site-settings";
import { absoluteTerms, deliveredTerms, sampleTerms } from "@/config/wording";
import {
  faqSchema,
  groupHomeWorks,
  publishProblems,
  serviceSchema,
  settingSchemas,
  workAuthorizationsSchema,
  workInfoSchema,
  workManifestSchema,
  workScoreFormSchema,
  type WorkCardData,
} from "@/modules/content";
import { asset, designWork, passingScore, realProject } from "../support/works";

const problemsOf = (value: unknown) =>
  workManifestSchema.safeParse(value).error?.issues.map(({ path, message }) => `${path.join(".")}: ${message}`) ?? [];

describe("作品填写规则（R5-05）", () => {
  it("合格的设计作品和真实项目可以通过", () => {
    expect(problemsOf(designWork("a"))).toEqual([]);
    expect(problemsOf(realProject("b"))).toEqual([]);
  });

  it.each([
    ["location", "某市"],
    ["year", 2025],
    ["clientName", "某公司"],
  ])("设计作品不能填写 %s", (key, value) => {
    expect(problemsOf(designWork("a", { [key]: value })).join()).toContain("设计作品不能填写");
  });

  it.each(["本项目已交付使用", "已竣工", "已落地实施", "客户评价很好", "合同金额 50 万元", "竣工日期 2025 年"])(
    "设计作品的说明里不能写“%s”，真实项目可以",
    (body) => {
      expect(problemsOf(designWork("a", { body })).join()).toContain("虚构业绩");
      expect(problemsOf(realProject("b", { body }))).toEqual([]);
    },
  );

  it("图片说明和成果清单里的虚构业绩同样拦截", () => {
    const assets = [asset("night.jpg", "rendering", { placement: "cover", caption: "已建成的外立面" })];
    expect(problemsOf(designWork("a", { assets })).join()).toContain("虚构业绩");
    const deliverables = [{ name: "竣工日期说明", count: 1 }];
    expect(problemsOf(designWork("a", { deliverables })).join()).toContain("虚构业绩");
  });

  it.each(["概念示例酒店", "样例酒店", "酒店示意"])("名称和要点不能出现“%s”", (title) => {
    expect(problemsOf(designWork("a", { title })).join()).toContain("首页和卡片");
    expect(problemsOf(designWork("a", { summary: title })).join()).toContain("首页和卡片");
  });

  it("不能使用绝对化用语", () => {
    expect(problemsOf(realProject("a", { summary: "全国领先的照明设计" })).join()).toContain("绝对化用语");
  });

  it("固定位置只能放一张效果图，且不能是 AI 生成的", () => {
    const cover = asset("night.jpg", "rendering", { placement: "cover" });
    expect(problemsOf(designWork("a", { assets: [cover, cover] })).join()).toContain("只能指定一张");
    expect(
      problemsOf(designWork("a", { assets: [asset("layout.png", "detail", { placement: "cover" })] })).join(),
    ).toContain("只有效果图");
    expect(problemsOf(designWork("a", { assets: [{ ...cover, aiGenerated: true }] })).join()).toContain(
      "AI 生成的图片只能放在成果图集",
    );
  });

  it("素材必须写明来源、授权和是否 AI 生成；写错的栏目名会指出来", () => {
    const incomplete = { file: "a.jpg", type: "rendering", alt: "图" };
    const text = problemsOf(designWork("a", { assets: [incomplete] })).join();
    for (const part of ["素材来源", "授权情况", "aiGenerated"]) expect(text).toContain(part);
    expect(workManifestSchema.safeParse(designWork("a", { sumary: "x" })).error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
    });
  });

  it.each(["Bad_Slug", "中文", "a--b", "-a", ""])("网址标识 %j 不合格", (slug) => {
    expect(problemsOf(designWork(slug)).join()).toContain("slug");
  });

  it("设计说明不超过 300 字", () => {
    expect(problemsOf(designWork("a", { body: "光".repeat(300) }))).toEqual([]);
    expect(problemsOf(designWork("a", { body: "光".repeat(301) })).join()).toContain("300");
  });

  it("仓库里的六套演示作品全部合格，素材都写明是占位图", () => {
    const folders = readdirSync("demo/works").filter((name) => !name.startsWith("_"));
    expect(folders).toHaveLength(6);
    for (const folder of folders) {
      const work = JSON.parse(readFileSync(`demo/works/${folder}/work.json`, "utf8"));
      expect(problemsOf(work), folder).toEqual([]);
      for (const { source } of work.assets) expect(source).toContain("占位图");
      expect(new Set(work.assets.map(({ type }: { type: string }) => type)).size, folder).toBe(6);
    }
  });

  it("录入说明里的模板可以直接使用", () => {
    expect(problemsOf(JSON.parse(readFileSync("docs/works/template/work.json", "utf8")))).toEqual([]);
  });
});

describe("后台表单（R6-09、R6-10）", () => {
  const id = "0198f0d2-0000-7000-8000-000000000001";
  const form = {
    work: null,
    title: "临江酒店",
    slug: "riverside-hotel",
    type: "design_work",
    buildingType: "hotel",
    summary: "竖向石材洗墙。",
    body: "灯光不能照进客房。",
    designPoints: "",
    scenes: "平日模式\r\n\r\n节日模式",
    deliverables: "立面灯位图 4 张\n安装大样 2\n灯具表3份",
    sortOrder: "10",
    year: "",
    location: "",
    clientName: "",
    featured: false,
  };
  const issues = (schema: { safeParse: (value: unknown) => { error?: { issues: { path: PropertyKey[]; message: string }[] } } }, value: unknown) =>
    schema.safeParse(value).error?.issues.map(({ path, message }) => `${path.join(".")}: ${message}`) ?? [];

  it("多行文字按行拆开，成果清单拆成名称、数量和单位，没填的不当作填错", () => {
    expect(workInfoSchema.parse(form)).toMatchObject({
      sortOrder: 10,
      designPoints: [],
      scenes: ["平日模式", "节日模式"],
      deliverables: [
        { name: "立面灯位图", count: 4, unit: "张" },
        { name: "安装大样", count: 2, unit: "张" },
        { name: "灯具表", count: 3, unit: "份" },
      ],
    });
  });

  it("与录入命令用同一套规则，写错时说清楚怎么改", () => {
    expect(issues(workInfoSchema, { ...form, deliverables: "立面灯位图" }).join()).toContain("名称 数量 单位");
    expect(issues(workInfoSchema, { ...form, body: "已竣工" }).join()).toContain("虚构业绩");
    expect(issues(workInfoSchema, { ...form, slug: "临江" }).join()).toContain("小写字母");
    expect(issues(workInfoSchema, { ...form, year: "二〇二五" }).join()).toContain("年份要填四位数字");
    expect(issues(workInfoSchema, null)).not.toEqual([]);
  });

  it("评分表单按项指出漏填的分数", () => {
    const scores = Object.fromEntries(Object.entries(passingScore).map(([key, value]) => [key, String(value)]));
    const input = { workId: id, version: 1, comment: "", ...scores };
    expect(workScoreFormSchema.parse(input).score).toEqual({ ...passingScore, comment: "" });
    expect(issues(workScoreFormSchema, { ...input, legal: undefined })).toEqual([expect.stringMatching(/^legal: .*整数分/)]);
    expect(issues(workScoreFormSchema, { ...input, legal: "6" }).join()).toContain("最高 5 分");
  });

  it("授权结束日期不能早于开始日期", () => {
    const item = { licensor: "某酒店", scope: "官网展示", validFrom: "2026-01-02", fileId: null };
    const check = (validUntil?: string) =>
      issues(workAuthorizationsSchema, { workId: id, version: 1, authorizations: [{ ...item, validUntil }] });
    expect(check()).toEqual([]);
    expect(check("2026-01-02")).toEqual([]);
    expect(check("2026-01-01").join()).toContain("不能早于开始日期");
  });

  it("服务项、常见问题、首页文案和关于页不能写绝对化用语", () => {
    const service = { serviceId: id, revision: "x", name: "灯光方案", summary: "行业第一", sortOrder: "0", isPublished: true };
    expect(issues(serviceSchema, service).join()).toContain("绝对化用语");
    expect(issues(serviceSchema, { ...service, summary: "从效果图到图纸" })).toEqual([]);
    const faq = { faqId: null, revision: null, question: "好吗", answer: "全国领先", sortOrder: "0", isPublished: true };
    expect(issues(faqSchema, faq).join()).toContain("绝对化用语");
    expect(issues(settingSchemas.home, { revision: "x", headline: "最好的照明设计", subheadline: "a" }).join()).toContain("headline: 不能使用");
    expect(issues(settingSchemas.legal, { revision: "x", privacyPolicy: "a", terms: "b", effectiveDate: "明天" }).join()).toContain("正确的日期");
  });
});

describe("发布前检查（handoff 9.10）", () => {
  const ready = {
    type: "design_work" as const,
    hasCover: true,
    unreviewedAssets: 0,
    brokenAssets: 0,
    score: passingScore,
    isAuthorized: false,
  };

  it("全部满足时可以发布", () => {
    expect(publishProblems(ready)).toEqual([]);
    expect(publishProblems({ ...ready, type: "real_project", isAuthorized: true })).toEqual([]);
  });

  it.each([
    [{ hasCover: false }, "主效果图"],
    [{ unreviewedAssets: 2 }, "2 个素材没有审核"],
    [{ brokenAssets: 1 }, "文件不可用"],
    [{ score: null }, "还没有评分"],
    [{ score: { ...passingScore, consistency: 3 } }, "“数据一致”只有 3 分"],
    [{ type: "real_project" as const }, "展示授权"],
  ])("%j 不能发布", (change, reason) => {
    expect(publishProblems({ ...ready, ...change }).join()).toContain(reason);
  });
});

describe("首页作品分组（handoff 9.3）", () => {
  const cards = (delivered: number, others: number) =>
    [...Array(delivered).fill(true), ...Array(others).fill(false)].map(
      (isDelivered, index) => ({ slug: `w${index}`, delivered: isDelivered }) as WorkCardData,
    );

  it.each([
    [0, 6, false, 6, 0],
    [1, 5, false, 6, 0],
    [2, 6, false, 6, 0],
    [3, 6, true, 3, 6],
    [8, 0, true, 6, 0],
    [0, 0, false, 0, 0],
  ])("%d 个真实项目、%d 个其他作品", (delivered, others, split, main, more) => {
    const groups = groupHomeWorks(cards(delivered, others));
    expect([groups.split, groups.main.length, groups.more.length]).toEqual([split, main, more]);
    if (split) expect(groups.main.every((card) => card.delivered)).toBe(true);
    expect(groups.more.some((card) => card.delivered)).toBe(false);
  });
});

describe("对外文案用词（R5-T8）", () => {
  const texts = JSON.stringify([
    site,
    defaultServices,
    defaultFaqs,
    deliverableInfo,
    processSteps,
    inquiryPreparation,
    defaultAbout,
    draftPrivacyPolicy,
    draftTerms,
    Object.values(siteSettingDefinitions).flatMap((entries) =>
      Object.values(entries).map(({ defaultValue }) => defaultValue),
    ),
  ]);

  it("没有绝对化用语、作品性质标注和虚构业绩", () => {
    for (const terms of [absoluteTerms, sampleTerms]) expect(terms.exec(texts)?.[0]).toBeUndefined();
    expect(deliveredTerms.exec(JSON.stringify([defaultServices, defaultFaqs, defaultAbout]))?.[0]).toBeUndefined();
  });

  it.each(["最佳", "行业领先", "顶级团队", "国内首家", "第一品牌", "唯一", "最好的设计"])("“%s”会被识别", (text) => {
    expect(absoluteTerms.test(text)).toBe(true);
  });
  it.each(["第一步", "最后确认", "最多 5 个", "最近更新", "第一次登录", "有图纸最好"])("“%s”不会误判", (text) => {
    expect(absoluteTerms.test(text)).toBe(false);
  });
});

describe("爬虫规则（R5-T7）", () => {
  it("正式环境允许收录，但禁止门户、后台、登录、接口和展示页", () => {
    const { rules, sitemap } = crawlRules({ APP_ENV: "production", APP_BASE_URL: "https://example.com" }) as {
      rules: { allow: string; disallow: string[] };
      sitemap: string;
    };
    expect(rules.allow).toBe("/");
    for (const path of ["/portal", "/admin", "/login", "/staff", "/api", "/design-system"]) {
      expect(rules.disallow).toContain(path);
    }
    expect(sitemap).toBe("https://example.com/sitemap.xml");
  });

  it.each(["development", "staging"] as const)("%s 全站禁止", (APP_ENV) => {
    expect(crawlRules({ APP_ENV, APP_BASE_URL: "https://example.com" })).toEqual({
      rules: { userAgent: "*", disallow: "/" },
    });
  });
});

describe("正文格式", () => {
  it("识别小标题、列表和段落，标签当作文字", () => {
    expect(parseRichText("第一段\r\n第二行\n\n## 标题\n说明\n- 甲\n- 乙\n\n<b>不解析</b>")).toEqual([
      { kind: "paragraph", text: "第一段\n第二行" },
      { kind: "heading", text: "标题" },
      { kind: "paragraph", text: "说明" },
      { kind: "list", items: ["甲", "乙"] },
      { kind: "paragraph", text: "<b>不解析</b>" },
    ]);
    expect(parseRichText("  \n\n ")).toEqual([]);
  });
});
