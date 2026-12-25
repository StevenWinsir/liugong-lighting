import { symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDatabaseUrl } from "@/config/env";
import { uploadPolicy } from "@/config/upload";
import {
  auditLogs,
  faqs,
  fileDerivatives,
  files,
  services,
  workAssets,
  workAuthorizations,
  works,
  workScores,
} from "@/db/schema";
import { seedBaseData, seedDemoReviewer } from "@/db/seed";
import { createDownload, runScheduledCleanup } from "@/modules/file";
import {
  findReviewer,
  getHomeWorks,
  getWork,
  importWork,
  listFaqs,
  listPublicWorkSlugs,
  listServices,
  listWorkFacets,
  listWorks,
  lookUpWork,
  prepareWorks,
  refreshAfterStartup,
  refreshAuthorizedWorks,
  serviceExists,
  workListSchema,
} from "@/modules/content";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { productionEnv, testEnv } from "../support/env";
import { createStudio, resetDatabase } from "../support/factory";
import { cosServer, expectAppError } from "../support/integration";
import {
  asset,
  createWorksRoot,
  designWork,
  importWorks,
  passingScore,
  realProject,
  writeWork,
} from "../support/works";

let studio: Awaited<ReturnType<typeof createStudio>>;
let reviewerId: string;

beforeAll(() => cosServer.start());
beforeEach(async () => {
  await cosServer.reset();
  await resetDatabase();
  studio = await createStudio();
  reviewerId = studio.admin.actor.userId;
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await cosServer.stop();
  await closeBoss();
  await closeDb();
});

const query = (params: Record<string, string> = {}) => workListSchema.parse(params);
const slugsIn = async (params?: Record<string, string>) =>
  (await listWorks(query(params))).items.map(({ slug }) => slug);
const expire = (slug: string) =>
  getDb()
    .update(workAuthorizations)
    .set({ validUntil: sql`(now() at time zone 'Asia/Shanghai')::date - 1` })
    .where(eq(workAuthorizations.workId, sql`(select id from works where slug = ${slug})`));

describe("作品录入（R5-06）", () => {
  it("内容、素材、评分全部写入，图片公开、方案册只有管理员能下载，并记录审计和刷新任务", async () => {
    await importWorks(
      reviewerId,
      designWork("test-hotel", {
        brochure: "../_files/brochure.pdf",
        assets: [
          asset("night.jpg", "rendering", { placement: "cover" }),
          asset("day.jpg", "rendering", { placement: "cover_day" }),
          asset("layout.png", "fixture_layout", { drawingNumber: "ZM-201", title: "布置图" }),
        ],
      }),
    );
    const work = (await getWork("test-hotel"))!;
    expect(work).toMatchObject({ type: "design_work", clientName: null, designPoints: ["客房侧灯具加遮光件"] });
    expect(work.coverDay).not.toBeNull();
    // 白天图只用于对比，不进图集
    expect(work.gallery.map(({ type }) => type)).toEqual(["rendering", "fixture_layout"]);
    expect(work.deliverableList).toEqual([{ name: "立面灯位图", count: 4, unit: "张" }]);
    expect(work.gallery[1]!.image.avif).toEqual([]);
    for (const { src } of [...work.cover.image.webp, ...work.cover.image.avif]) {
      expect((await fetch(src)).status).toBe(200);
    }

    const [row] = await getDb().select().from(works);
    const [brochure] = await getDb().select().from(files).where(eq(files.id, row!.brochureFileId!));
    expect(brochure).toMatchObject({ bucket: "private", scene: "workBrochure", status: "available" });
    await expect(createDownload(studio.admin.actor, brochure!.id, { mode: "attachment", ip: "203.0.113.10" })).resolves.toBeTruthy();
    for (const { actor } of [studio.customerA, studio.designerA]) {
      await expect(createDownload(actor, brochure!.id, { mode: "attachment", ip: "203.0.113.10" })).rejects.toMatchObject({
        name: "AppError",
      });
    }

    const scores = await getDb().select().from(workScores);
    expect(scores).toMatchObject([{ ...passingScore, reviewerId }]);
    const audits = await getDb().select().from(auditLogs).where(eq(auditLogs.action, "work.imported"));
    expect(audits).toMatchObject([{ actorId: reviewerId, objectId: row!.id }]);
    const { rows: jobs } = await getDb().execute(
      sql`select data from pgboss.job where name = 'cacheRefresh'`,
    );
    // 整个作品只刷新一次，不是每张图一次
    expect(jobs).toEqual([{ data: { tags: ["works", "work:test-hotel"] } }]);
  });

  it("图纸用无损压缩并保留大尺寸", async () => {
    await importWorks(reviewerId, designWork("a"));
    const variants = await getDb()
      .select({ variant: fileDerivatives.variant, width: fileDerivatives.width })
      .from(fileDerivatives)
      .innerJoin(files, eq(files.id, fileDerivatives.fileId))
      .where(eq(files.scene, "workDrawing"));
    // 测试图宽 1200，最大一档用原图宽度；真实图纸可到 4800
    expect(variants.map(({ width }) => width).sort()).toEqual([1200, 960]);
    expect(variants.every(({ variant }) => variant.endsWith(".webp"))).toBe(true);
    expect(uploadPolicy.drawingWidths.at(-1)).toBeGreaterThanOrEqual(4000);
  });

  it("重复录入是整体替换；改网址标识后，旧标识指向新标识", async () => {
    await importWorks(reviewerId, designWork("old-name"));
    await importWorks(reviewerId, designWork("old-name", { title: "改过的名称" }));
    expect(await getDb().select().from(works)).toMatchObject([{ title: "改过的名称", version: 2 }]);
    expect(await getDb().select().from(workAssets)).toHaveLength(2);

    await importWorks(reviewerId, designWork("new-name", { previousSlugs: ["old-name"] }));
    expect(await getDb().select().from(works)).toHaveLength(1);
    expect(await lookUpWork("old-name")).toEqual({ movedTo: "new-name" });
    expect(await lookUpWork("new-name")).toBe("found");
    expect(await lookUpWork("nope")).toBe("missing");

    // 再改一次，两个旧标识都直接指向最新的
    await importWorks(reviewerId, designWork("newest", { previousSlugs: ["new-name"] }));
    expect(await lookUpWork("old-name")).toEqual({ movedTo: "newest" });
  });

  it.each([
    ["没有主效果图", { assets: [asset("night.jpg", "rendering")] }, "主效果图"],
    [
      "素材没有审核",
      { assets: [asset("night.jpg", "rendering", { placement: "cover", reviewed: false })] },
      "没有审核",
    ],
    ["没有评分", { score: undefined }, "还没有评分"],
    ["有一项低于 4 分", { score: { ...passingScore, drawings: 3 } }, "图纸深度"],
  ])("%s时不能发布，原来的内容不受影响", async (_, change, reason) => {
    await importWorks(reviewerId, designWork("a", { title: "原来的" }));
    await getDb().delete(workScores);
    await expectAppError(importWorks(reviewerId, designWork("a", change)), "invalid_input", reason);
    expect(await getDb().select().from(works)).toMatchObject([{ title: "原来的", version: 1 }]);
  });

  it("不发布的作品任何地方都看不到", async () => {
    await importWorks(reviewerId, designWork("draft", { publish: false }));
    expect(await slugsIn()).toEqual([]);
    expect(await getWork("draft")).toBeNull();
    expect(await lookUpWork("draft")).toBe("missing");
    expect((await getHomeWorks()).main).toEqual([]);
  });

  it("有一个作品不合格就全部不录入，并一次列出所有问题", async () => {
    const root = await createWorksRoot();
    await writeWork(root, "good", designWork("good"));
    await writeWork(root, "bad-type", designWork("bad", { location: "某市" }));
    await writeWork(root, "no-file", designWork("none", { assets: [asset("missing.jpg", "rendering")] }));
    const error = await prepareWorks(root).catch((reason: Error) => reason);
    expect(String(error)).toMatch(/bad-type[\s\S]*不能填写地点[\s\S]*no-file[\s\S]*找不到文件/);
  });

  it("不能引用录入目录以外的文件，符号链接也不行", async () => {
    const root = await createWorksRoot();
    await writeFile(join(root, "..", "outside.jpg"), "x");
    await symlink("/etc/hosts", join(root, "_files", "link.jpg"));
    await writeWork(root, "a", designWork("a", { assets: [asset("../../outside.jpg", "rendering")] }));
    await expectAppError(prepareWorks(root), "invalid_input", "必须放在录入目录里");
    await writeWork(root, "a", designWork("a", { assets: [asset("link.jpg", "rendering")] }));
    await expectAppError(prepareWorks(root), "invalid_input", "必须放在录入目录里");
  });

  it("扩展名与内容不符的文件被拒绝", async () => {
    const root = await createWorksRoot();
    await writeFile(join(root, "_files", "fake.jpg"), "不是图片，只是改了扩展名");
    await writeWork(root, "a", designWork("a", { assets: [asset("fake.jpg", "rendering", { placement: "cover" })] }));
    const [work] = await prepareWorks(root);
    await expectAppError(importWork(work!, { reviewerId }), "invalid_input", "fake.jpg");
  });

  it("正式环境拒绝占位和演示素材", async () => {
    // 数据库地址也要换：README 的示例密码在正式环境会先被环境变量校验拦下。这里不会连接数据库
    const DATABASE_URL = getDatabaseUrl();
    vi.resetModules();
    const useEnv = (values: Record<string, string>) => {
      for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
    };
    useEnv(productionEnv);
    try {
      const production = await import("@/modules/content");
      await expect(production.prepareWorks("demo/works")).rejects.toThrow("不能进入正式环境");
    } finally {
      // 不能用 unstubAllEnvs，它会把 integration-env 里设好的也清掉
      useEnv({ ...testEnv, DATABASE_URL });
    }
  });

  it("审核人必须是在职的管理员；演示审核人不能登录", async () => {
    expect(await findReviewer(" Admin@example.com ")).toBe(reviewerId);
    await expectAppError(findReviewer("designer-a@example.com"), "invalid_input", "没有找到");
    const demo = await seedDemoReviewer(getDb(), "development");
    expect(await seedDemoReviewer(getDb(), "development")).toBe(demo);
    await expectAppError(findReviewer("demo-reviewer@demo.invalid"), "invalid_input", "没有找到");
    await expect(seedDemoReviewer(getDb(), "production")).rejects.toThrow("拒绝写入演示数据");
  });

  it("在用的图片和方案册不会被清理，替换下来的到期后清理", async () => {
    const files_ = { brochure: "../_files/brochure.pdf" };
    await importWorks(reviewerId, designWork("a", files_));
    await importWorks(reviewerId, designWork("a", files_));
    await getDb().update(files).set({ createdAt: sql`now() - interval '60 days'`, updatedAt: sql`now() - interval '60 days'` });
    await runScheduledCleanup("expired");
    const left = await getDb().select().from(files).where(eq(files.status, "available"));
    const [work] = await getDb().select().from(works);
    const used = await getDb().select().from(workAssets);
    expect(left.filter(({ deletedAt }) => !deletedAt).map(({ id }) => id).sort()).toEqual(
      [work!.brochureFileId!, ...used.map(({ fileId }) => fileId!)].sort(),
    );
    expect((await getWork("a"))?.gallery).toHaveLength(2);
  });
});

describe("真实项目与授权（R5-T3、R5-T4）", () => {
  it("1 个真实项目排最前并标已交付；满 3 个拆成两组", async () => {
    await importWorks(reviewerId, designWork("d1", { sortOrder: 1 }), designWork("d2", { sortOrder: 2 }), designWork("hidden", { featured: false }));
    expect(await getHomeWorks()).toMatchObject({ split: false, main: [{ slug: "d1" }, { slug: "d2" }] });

    await importWorks(reviewerId, realProject("r1", { sortOrder: 99 }));
    const one = await getHomeWorks();
    expect(one.split).toBe(false);
    expect(one.main.map(({ slug, delivered }) => [slug, delivered])).toEqual([
      ["r1", true],
      ["d1", false],
      ["d2", false],
    ]);

    await importWorks(reviewerId, realProject("r2"), realProject("r3"));
    const three = await getHomeWorks();
    expect(three.split).toBe(true);
    expect(three.main.map(({ slug }) => slug).sort()).toEqual(["r1", "r2", "r3"]);
    expect(three.main.every(({ delivered }) => delivered)).toBe(true);
    expect(three.more.map(({ slug }) => slug)).toEqual(["d1", "d2"]);
  });

  it("授权过期后，首页、列表、详情、站点地图和网址核对全部查不到", async () => {
    await importWorks(reviewerId, realProject("r1"), designWork("d1"));
    expect(await slugsIn()).toEqual(["r1", "d1"]);
    await expire("r1");
    expect(await slugsIn()).toEqual(["d1"]);
    expect(await getWork("r1")).toBeNull();
    expect(await lookUpWork("r1")).toBe("missing");
    expect((await listPublicWorkSlugs()).map(({ slug }) => slug)).toEqual(["d1"]);
    expect((await getHomeWorks()).main.map(({ slug }) => slug)).toEqual(["d1"]);
  });

  it("没有授权、授权还没开始或已经过期的真实项目不能发布", async () => {
    const authorization = { licensor: "测试客户", scope: "网站展示" };
    for (const authorizations of [
      [],
      [{ ...authorization, validFrom: "2999-01-01" }],
      [{ ...authorization, validFrom: "2020-01-01", validUntil: "2020-12-31" }],
    ]) {
      await expectAppError(
        importWorks(reviewerId, realProject("r1", { authorizations })),
        "invalid_input",
        "展示授权",
      );
    }
  });

  it("每天的任务刷新列表和每个真实项目的页面", async () => {
    await importWorks(reviewerId, realProject("r1"), designWork("d1"));
    await expire("r1");
    const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    await refreshAuthorizedWorks();
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(request.mock.calls[0]![1]!.body))).toEqual({ tags: ["works", "work:r1"] });
  });

  it("网站启动后刷新全部公开内容，网站还没开始监听时自动重试", { timeout: 15_000 }, async () => {
    await importWorks(reviewerId, realProject("r1"), designWork("d1"));
    vi.spyOn(getLogger(), "info").mockImplementation(() => undefined);
    const request = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValue(new Response("{}"));
    await refreshAfterStartup();
    expect(request).toHaveBeenCalledTimes(2);
    const { tags } = JSON.parse(String(request.mock.calls[1]![1]!.body)) as { tags: string[] };
    expect(tags.sort()).toEqual(["faqs", "services", "site-settings", "work:d1", "work:r1", "works"]);
  });
});

describe("作品列表（R5-03）", () => {
  it("按建筑类型和成果类型筛选，条件只列有内容的", async () => {
    await importWorks(
      reviewerId,
      designWork("hotel"),
      designWork("bridge", {
        buildingType: "bridge",
        assets: [asset("night.jpg", "rendering", { placement: "cover" })],
      }),
    );
    expect(await slugsIn({ building: "bridge" })).toEqual(["bridge"]);
    expect(await slugsIn({ deliverable: "fixture_layout" })).toEqual(["hotel"]);
    expect(await slugsIn({ building: "bridge", deliverable: "fixture_layout" })).toEqual([]);
    expect(await slugsIn({ building: "不存在", page: "-3" })).toHaveLength(2);
    expect(await listWorkFacets()).toEqual({
      buildings: ["hotel", "bridge"],
      deliverables: ["rendering", "fixture_layout"],
    });
  });

  it("没有任何作品时返回空结果，不报错", async () => {
    expect(await listWorks(query())).toEqual({ items: [], pageCount: 0 });
    expect(await listWorkFacets()).toEqual({ buildings: [], deliverables: [] });
    expect(await getHomeWorks()).toEqual({
      split: false, main: [], more: [], leadDay: null, hero: null, samples: [],
    });
  });

  it("AI 生成的图片不会出现在首页成果样图里", async () => {
    await importWorks(
      reviewerId,
      designWork("a", {
        assets: [
          asset("night.jpg", "rendering", { placement: "cover" }),
          asset("day.jpg", "model", { aiGenerated: true }),
        ],
      }),
    );
    expect((await getHomeWorks()).samples.map(({ type }) => type)).toEqual(["rendering"]);
    expect((await getWork("a"))!.gallery.find(({ type }) => type === "model")!.isAiGenerated).toBe(true);
  });
});

describe("数据库约束（R5-05）", () => {
  it("绕过录入规则直接写库，设计作品也不能带客户信息，图纸不能当主图", async () => {
    await importWorks(reviewerId, designWork("a"));
    await expect(getDb().update(works).set({ clientName: "某公司" })).rejects.toMatchObject({
      cause: { constraint: "works_design_work_has_no_client" },
    });
    await expect(
      getDb().update(workAssets).set({ placement: "cover_day" }).where(eq(workAssets.deliverableType, "fixture_layout")),
    ).rejects.toMatchObject({ cause: { constraint: "work_assets_placement_is_rendering" } });
  });
});

describe("服务项与常见问题（R5-02、R5-07）", () => {
  beforeEach(async () => {
    await getDb().delete(services);
    await getDb().delete(faqs);
  });

  it("基础数据四项服务的栏目都有内容，停用的不公开", async () => {
    await seedBaseData(getDb());
    const list = await listServices();
    expect(list).toHaveLength(4);
    for (const item of list) {
      for (const value of [item.body, item.duration]) expect(value).not.toBe("");
      for (const value of [item.receives, item.suitableFor, item.materials]) {
        expect(value.length).toBeGreaterThan(0);
      }
    }
    await getDb().update(services).set({ isPublished: false }).where(eq(services.slug, "modeling"));
    expect(await listServices()).toHaveLength(3);
    expect(await serviceExists("modeling")).toBe(false);
    expect(await serviceExists("concept-rendering")).toBe(true);
    expect((await listFaqs()).length).toBeGreaterThanOrEqual(4);
  });

  it("以前写入的服务补上新栏目，业主改过的不覆盖", async () => {
    await seedBaseData(getDb());
    const blank = { body: "", suitableFor: [], materials: [], duration: "" };
    await getDb().update(services).set(blank).where(eq(services.slug, "modeling"));
    await getDb().update(services).set({ ...blank, duration: "约两周" }).where(eq(services.slug, "concept-rendering"));
    expect(await seedBaseData(getDb())).toBe(1);
    const list = await listServices();
    expect(list.find(({ slug }) => slug === "modeling")!.body).not.toBe("");
    expect(list.find(({ slug }) => slug === "concept-rendering")).toMatchObject({ body: "", duration: "约两周" });
  });
});
