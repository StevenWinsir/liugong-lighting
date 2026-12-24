import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getEnv } from "@/config/env";
import type { UploadScene } from "@/config/upload";
import { auditLogs, faqs, services, siteSettings, workAssets, works } from "@/db/schema";
import { seedBaseData } from "@/db/seed";
import {
  addWorkScore,
  deleteFaq,
  faqSchema,
  getManagedService,
  getManagedSettings,
  getManagedWork,
  getSiteSettings,
  getWork,
  listFaqs,
  listManagedFaqs,
  listManagedServices,
  listManagedWorks,
  listServices,
  lookUpWork,
  previewWork,
  saveFaq,
  saveService,
  saveSettings,
  saveWorkAssets,
  saveWorkAuthorizations,
  saveWorkInfo,
  serviceSchema,
  settingSchemas,
  setWorkPublished,
  workAssetsSchema,
  workAuthorizationsSchema,
  workInfoSchema,
  workScoreFormSchema,
  type SettingGroup,
} from "@/modules/content";
import { completeUpload, createUpload, createUploadSchema, processFile } from "@/modules/file";
import type { Actor } from "@/modules/identity";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { uploadWith } from "../support/cos";
import { createStudio, createUser, resetDatabase } from "../support/factory";
import { cosServer, expectAppError } from "../support/integration";
import { photo, samples } from "../support/samples";
import { designWork, importWorks, passingScore, realProject } from "../support/works";

const ip = "203.0.113.10";
let studio: Awaited<ReturnType<typeof createStudio>>;
let admin: Actor;
let picture: Buffer;

beforeAll(async () => {
  await cosServer.start();
  picture = await photo();
});
beforeEach(async () => {
  await cosServer.reset();
  await resetDatabase();
  for (const table of [siteSettings, services, faqs]) await getDb().delete(table);
  studio = await createStudio();
  admin = studio.admin.actor;
});
afterAll(async () => {
  await cosServer.stop();
  await closeBoss();
  await closeDb();
});

/** 上传一个文件并等它处理完，返回编号 */
async function upload(scene: UploadScene, name: string, body: Buffer, actor = admin) {
  const ticket = await createUpload(
    actor,
    createUploadSchema.parse({ scene, draftId: randomUUID(), name, size: body.length, modifiedAt: 1_700_000_000_000 }),
  );
  await uploadWith(ticket, body);
  await completeUpload(actor, ticket.fileId);
  await processFile(ticket.fileId);
  return ticket.fileId;
}

/** 后台表单提交的样子：数字、多行都是文字 */
const infoForm = (extra: Record<string, unknown> = {}) => ({
  work: null,
  title: "临江酒店",
  slug: "riverside-hotel",
  type: "design_work",
  buildingType: "hotel",
  summary: "竖向石材洗墙，檐口线性勾勒。",
  body: "业主关心夜间效果，灯光不能照进客房。",
  designPoints: "客房侧灯具加遮光件\n\n檐口勾勒",
  scale: "",
  facadeMaterials: "",
  designScope: "",
  colorTemperature: "",
  scenes: "平日模式",
  deliverables: "立面灯位图 4 张\n安装大样 2",
  sortOrder: "10",
  featured: true,
  ...extra,
});
const targetOf = async (workId: string) => {
  const { version } = await getManagedWork(admin, workId);
  return { workId, version };
};
const createWork = async (extra: Record<string, unknown> = {}) =>
  (await saveWorkInfo(admin, workInfoSchema.parse(infoForm(extra)), ip)).workId;
const assetInput = (fileId: string, extra: Record<string, unknown> = {}) => ({
  fileId,
  type: "rendering",
  placement: "cover",
  drawingNumber: "",
  title: "",
  caption: "",
  alt: "酒店夜景",
  source: "本工作室制作",
  license: "自有版权",
  aiGenerated: false,
  reviewed: true,
  ...extra,
});
const saveAssets = async (workId: string, assets: unknown[], brochureFileId: string | null = null) =>
  saveWorkAssets(admin, workAssetsSchema.parse({ ...(await targetOf(workId)), assets, brochureFileId }), ip);
const score = async (workId: string, values: Record<string, unknown> = {}) =>
  addWorkScore(
    admin,
    workScoreFormSchema.parse({ ...(await targetOf(workId)), ...passingScore, comment: "", ...values }),
    ip,
  );
const publish = async (workId: string, value = true) =>
  setWorkPublished(admin, { ...(await targetOf(workId)), publish: value }, ip);
const authorize = async (workId: string, period: { validFrom: string; validUntil?: string }) =>
  saveWorkAuthorizations(
    admin,
    workAuthorizationsSchema.parse({
      ...(await targetOf(workId)),
      authorizations: [{ licensor: "某酒店", scope: "官网展示", fileId: null, ...period }],
    }),
    ip,
  );
const idOf = async (slug: string) =>
  (await getDb().select({ id: works.id }).from(works).where(eq(works.slug, slug)))[0]!.id;
const auditsOf = async (action: string) =>
  getDb()
    .select()
    .from(auditLogs)
    .where(sql`${auditLogs.action} = ${action}`);

describe("后台维护作品（R6-09）", () => {
  it("从新增到发布：填资料、传图、评分，每一步后说明还差什么，发布后官网能看到", async () => {
    const workId = await createWork();
    expect((await getManagedWork(admin, workId)).problems).toEqual(["没有主效果图", "还没有评分"]);
    await expectAppError(publish(workId), "conflict", "没有主效果图；还没有评分");

    const [cover, layout, brochure] = [
      await upload("workAsset", "夜景.jpg", picture),
      await upload("workDrawing", "灯位图.jpg", await photo(1600, 1000)),
      await upload("workBrochure", "方案册.pdf", samples.pdf!),
    ];
    await saveAssets(
      workId,
      [
        assetInput(cover),
        assetInput(layout, { type: "fixture_layout", placement: undefined, drawingNumber: "ZM-201", reviewed: false }),
      ],
      brochure,
    );
    expect((await listManagedWorks(admin))[0]!.problems).toEqual(["有 1 个素材没有审核", "还没有评分"]);
    await saveAssets(
      workId,
      [
        assetInput(cover),
        assetInput(layout, { type: "fixture_layout", placement: undefined, drawingNumber: "ZM-201" }),
      ],
      brochure,
    );
    await score(workId);
    expect(await getWork("riverside-hotel")).toBeNull();
    const change = await publish(workId);
    expect(change.tags).toEqual(["works", "work:riverside-hotel"]);

    expect(await getWork("riverside-hotel")).toMatchObject({
      title: "临江酒店",
      designPoints: ["客房侧灯具加遮光件", "檐口勾勒"],
      deliverableList: [
        { name: "立面灯位图", count: 4, unit: "张" },
        { name: "安装大样", count: 2, unit: "张" },
      ],
    });
    const managed = await getManagedWork(admin, workId);
    expect(managed).toMatchObject({ isPublished: true, problems: [], brochure: { fileName: "方案册.pdf" } });
    expect(managed.assets.map(({ reviewer, warning }) => [reviewer, warning])).toEqual([
      ["负责人", expect.stringContaining("建议不低于")],
      ["负责人", expect.stringContaining("建议不低于")],
    ]);
    expect(await auditsOf("work.published")).toMatchObject([{ actorId: admin.userId, objectId: workId, ip }]);
  });

  it("R6-T10 没有授权的真实项目、低于 4 分的作品不能发布，并说明原因", async () => {
    await importWorks(
      admin.userId,
      realProject("no-consent", { authorizations: [], publish: false }),
      designWork("low-score", { publish: false, score: { ...passingScore, legal: 3, layout: 2 } }),
    );
    await expectAppError(publish(await idOf("no-consent")), "conflict", "真实项目没有在有效期内的展示授权");
    const low = publish(await idOf("low-score"));
    await expectAppError(low, "conflict", "只有 2 分，低于 4 分");
    await expect(low).rejects.toThrow("只有 3 分，低于 4 分");
    // 授权还没开始、已经过期的同样不行
    for (const period of [
      { validFrom: "2099-01-01" },
      { validFrom: "2020-01-01", validUntil: "2020-12-31" },
    ]) {
      await authorize(await idOf("no-consent"), period);
      await expectAppError(publish(await idOf("no-consent")), "conflict", "展示授权");
    }
    for (const slug of ["no-consent", "low-score"]) expect(await getWork(slug)).toBeNull();

    await authorize(await idOf("no-consent"), { validFrom: "2025-01-01" });
    await publish(await idOf("no-consent"));
    expect(await getWork("no-consent")).not.toBeNull();
    await score(await idOf("low-score"));
    await publish(await idOf("low-score"));
    expect(await getWork("low-score")).not.toBeNull();
  });

  it("已发布的作品：改资料和图片导致不合格时不保存；评分变低、撤回授权时保存并自动撤下", async () => {
    await importWorks(admin.userId, designWork("published"), realProject("delivered"));
    const id = await idOf("published");
    await expectAppError(saveAssets(id, []), "conflict", "没有保存：没有主效果图");
    expect(await getDb().select().from(workAssets).where(eq(workAssets.workId, id))).toHaveLength(2);
    expect(await getWork("published")).not.toBeNull();

    expect((await score(id, { drawings: "3" })).takenDown).toEqual([expect.stringContaining("只有 3 分")]);
    expect(await getManagedWork(admin, id)).toMatchObject({ isPublished: false, scores: [{ drawings: 3 }, {}] });
    expect(await getWork("published")).toBeNull();

    const delivered = await idOf("delivered");
    const { takenDown } = await saveWorkAuthorizations(
      admin,
      { ...(await targetOf(delivered)), authorizations: [] },
      ip,
    );
    expect(takenDown).toEqual(["真实项目没有在有效期内的展示授权"]);
    expect(await getWork("delivered")).toBeNull();
  });

  it("主动撤下后官网看不到，内容还在，可以再次发布", async () => {
    await importWorks(admin.userId, designWork("a"));
    const id = await idOf("a");
    await publish(id, false);
    expect(await getWork("a")).toBeNull();
    await publish(id);
    expect(await getWork("a")).not.toBeNull();
  });

  it("改网址标识后旧网址指向新的；不能用别的作品正在用或用过的标识", async () => {
    await importWorks(admin.userId, designWork("first"), designWork("second"));
    const save = async (slug: string, to: string) =>
      saveWorkInfo(admin, workInfoSchema.parse(infoForm({ work: await targetOf(await idOf(slug)), slug: to })), ip);
    const { tags } = await save("first", "renamed");
    expect(tags).toEqual(["works", "work:renamed", "work:first"]);
    expect(await lookUpWork("first")).toEqual({ movedTo: "renamed" });
    await expectAppError(save("second", "renamed"), "conflict", "已经被作品");
    await expectAppError(save("second", "first"), "conflict", "已经被作品");
    // 换回自己用过的可以
    await save("renamed", "first");
    expect(await getWork("first")).not.toBeNull();
  });

  it("两个人同时改，后保存的收到提示，不覆盖前一个人的内容", async () => {
    const workId = await createWork();
    const work = await targetOf(workId);
    await saveWorkInfo(admin, workInfoSchema.parse(infoForm({ work, title: "先保存的" })), ip);
    await expectAppError(
      saveWorkInfo(admin, workInfoSchema.parse(infoForm({ work, title: "后保存的" })), ip),
      "conflict",
      "刚被其他人改过",
    );
    await expectAppError(setWorkPublished(admin, { ...work, publish: true }, ip), "conflict", "刚被其他人改过");
    expect(await getManagedWork(admin, workId)).toMatchObject({ title: "先保存的" });
  });

  it("素材：不能用别人上传的、别处用过的、不能显示的文件；两张主效果图、图纸混用类型都不保存", async () => {
    const workId = await createWork();
    const other = await createWork({ slug: "other" });
    const cover = await upload("workAsset", "夜景.jpg", picture);
    await saveAssets(workId, [assetInput(cover)]);
    await expectAppError(saveAssets(other, [assetInput(cover)]), "conflict");
    const { id } = await createUser({ email: "second@example.com", role: "admin" });
    const second: Actor = { ...admin, userId: id, email: "second@example.com" };
    const foreign = await upload("workAsset", "别人的.jpg", picture, second);
    await expectAppError(saveAssets(workId, [assetInput(foreign)]), "conflict");
    const layout = await upload("workDrawing", "灯位图.jpg", picture);
    await expectAppError(saveAssets(workId, [assetInput(cover), assetInput(layout, { placement: undefined })]), "conflict");
    const day = await upload("workAsset", "日景.jpg", picture);
    await expectAppError(saveAssets(workId, [assetInput(cover), assetInput(day)]), "invalid_input", "只能指定一张");
    await expectAppError(
      saveAssets(workId, [assetInput(cover, { type: "fixture_layout", placement: undefined })]),
      "invalid_input",
      "请删除后重新上传",
    );
    await expectAppError(
      saveAssets(workId, [assetInput(cover, { title: "已竣工实景" })]),
      "invalid_input",
      "第 1 个素材",
    );
    expect((await getManagedWork(admin, workId)).assets).toHaveLength(1);
  });

  it("正式环境不能保存占位素材", async () => {
    const workId = await createWork();
    const cover = await upload("workAsset", "夜景.jpg", picture);
    const target = await targetOf(workId);
    const env = getEnv();
    const appEnv = env.APP_ENV;
    env.APP_ENV = "production";
    try {
      await expectAppError(
        saveWorkAssets(
          admin,
          workAssetsSchema.parse({ ...target, assets: [assetInput(cover, { source: "占位图" })], brochureFileId: null }),
          ip,
        ),
        "invalid_input",
        "占位",
      );
    } finally {
      env.APP_ENV = appEnv;
    }
  });

  it("设计作品不能登记授权；有授权记录的真实项目要先删除授权才能改成设计作品", async () => {
    const design = await createWork();
    await expectAppError(authorize(design, { validFrom: "2025-01-01" }), "invalid_input", "不需要授权");
    await importWorks(admin.userId, realProject("real"));
    const real = await idOf("real");
    const change = async () =>
      saveWorkInfo(admin, workInfoSchema.parse(infoForm({ work: await targetOf(real), slug: "real" })), ip);
    await expectAppError(change(), "conflict", "请先删除授权记录");
    await saveWorkAuthorizations(admin, { ...(await targetOf(real)), authorizations: [] }, ip);
    await change();
    expect(await getManagedWork(admin, real)).toMatchObject({ type: "design_work", clientName: null });
  });

  it("没有发布的作品只有管理员能预览，客户和设计师不能查看、修改、发布", async () => {
    const workId = await createWork();
    expect(await previewWork(admin, workId)).toBeNull();
    await saveAssets(workId, [assetInput(await upload("workAsset", "夜景.jpg", picture), { reviewed: false })]);
    expect(await previewWork(admin, workId)).toMatchObject({ title: "临江酒店" });
    expect(await getWork("riverside-hotel")).toBeNull();
    await expectAppError(previewWork(admin, randomUUID()), "not_found");
    await expectAppError(getManagedWork(admin, randomUUID()), "not_found");

    const target = await targetOf(workId);
    for (const { actor } of [studio.customerA, studio.designerA]) {
      await expectAppError(previewWork(actor, workId), "not_found");
      await expectAppError(listManagedWorks(actor), "not_found");
      await expectAppError(getManagedWork(actor, workId), "not_found");
      await expectAppError(saveWorkInfo(actor, workInfoSchema.parse(infoForm()), ip), "not_found");
      await expectAppError(saveWorkAssets(actor, { ...target, assets: [], brochureFileId: null }, ip), "not_found");
      await expectAppError(saveWorkAuthorizations(actor, { ...target, authorizations: [] }, ip), "not_found");
      await expectAppError(
        addWorkScore(actor, workScoreFormSchema.parse({ ...target, ...passingScore, comment: "" }), ip),
        "not_found",
      );
      await expectAppError(setWorkPublished(actor, { ...target, publish: true }, ip), "not_found");
    }
  });
});

describe("服务项和常见问题（R6-09）", () => {
  beforeEach(() => seedBaseData(getDb()));

  it("改服务项后官网内容随之变化；后保存的收到冲突提示；设计师不能改", async () => {
    const [service] = await listManagedServices(admin);
    const input = serviceSchema.parse({
      ...service,
      serviceId: service!.id,
      summary: "改过的说明",
      receives: "效果图\n灯位图",
      suitableFor: "",
      materials: "",
      sortOrder: "0",
    });
    await expectAppError(saveService(studio.designerA.actor, input, ip), "not_found");
    await saveService(admin, input, ip);
    expect((await listServices())[0]).toMatchObject({ summary: "改过的说明", receives: ["效果图", "灯位图"] });
    await expectAppError(saveService(admin, input, ip), "conflict", "刚被其他人改过");
    const { revision } = await getManagedService(admin, service!.id);
    await saveService(admin, { ...input, revision, isPublished: false }, ip);
    expect((await listServices()).map(({ slug }) => slug)).not.toContain(service!.slug);
    await expectAppError(getManagedService(admin, randomUUID()), "not_found");
  });

  it("常见问题可以新增、修改、暂不显示和删除", async () => {
    const before = (await listFaqs()).length;
    const faq = (extra: Record<string, unknown>) =>
      faqSchema.parse({ faqId: null, revision: null, question: "可以分期吗", answer: "可以。", sortOrder: "5", isPublished: true, ...extra });
    await saveFaq(admin, faq({}), ip);
    expect(await listFaqs()).toHaveLength(before + 1);
    const created = async () => (await listManagedFaqs(admin)).find(({ question }) => question === "可以分期吗")!;
    const { id, revision } = await created();
    await saveFaq(admin, faq({ faqId: id, revision, isPublished: false }), ip);
    expect(await listFaqs()).toHaveLength(before);
    await expectAppError(saveFaq(admin, faq({ faqId: id, revision }), ip), "conflict");
    await expectAppError(deleteFaq(studio.designerA.actor, id, ip), "not_found");
    await deleteFaq(admin, id, ip);
    expect(await created()).toBeUndefined();
    await expectAppError(deleteFaq(admin, id, ip), "not_found");
    await expectAppError(saveFaq(admin, faq({ faqId: id, revision }), ip), "not_found");
    expect(await auditsOf("faq.deleted")).toHaveLength(1);
  });
});

describe("站点设置（R6-10）", () => {
  const save = async (group: SettingGroup, values: Record<string, unknown>, actor = admin) =>
    saveSettings(
      actor,
      group,
      settingSchemas[group].parse({ revision: (await getManagedSettings(admin)).revisions[group], ...values }),
      ip,
    );

  it("第一次保存和以后修改都生效，并记录审计；两人同时改有提示", async () => {
    const { revisions } = await getManagedSettings(admin);
    expect(revisions.contact).toBe("default");
    const contact = { phone: "0755-12345678", address: "某市", wechatImage: "keep" };
    await save("contact", contact);
    expect((await getSiteSettings()).contact).toMatchObject({ phone: "0755-12345678", wechatQrUrl: "" });
    await expectAppError(
      saveSettings(admin, "contact", { ...contact, revision: revisions.contact }, ip),
      "conflict",
      "刚被其他人改过",
    );
    await save("home", { headline: "夜景照明", subheadline: "设计到施工图" });
    expect((await getSiteSettings()).home.headline).toBe("夜景照明");
    expect(await auditsOf("settings.updated")).toMatchObject([{ objectId: "contact" }, { objectId: "home" }]);
    const { rows } = await getDb().execute(sql`select data from pgboss.job where name = 'cacheRefresh'`);
    expect(rows).toContainEqual({ data: { tags: ["site-settings"] } });
    await expectAppError(save("home", { headline: "a", subheadline: "b" }, studio.designerA.actor), "not_found");
    await expectAppError(getManagedSettings(studio.designerA.actor), "not_found");
  });

  it("微信二维码：上传后显示在官网，可以移除；不是图片的不能用", async () => {
    const contact = { phone: "", address: "" };
    await save("contact", { ...contact, wechatImage: await upload("workAsset", "二维码.jpg", picture) });
    const { wechatQrUrl } = (await getSiteSettings()).contact;
    expect((await fetch(wechatQrUrl)).status).toBe(200);
    await save("contact", { ...contact, wechatImage: "keep", phone: "13800138000" });
    expect((await getSiteSettings()).contact).toMatchObject({ phone: "13800138000", wechatQrUrl });
    await save("contact", { ...contact, wechatImage: "remove" });
    expect((await getSiteSettings()).contact.wechatQrUrl).toBe("");
    await expectAppError(save("contact", { ...contact, wechatImage: randomUUID() }), "conflict");
  });

  it("通知接收人只能选在职员工", async () => {
    await save("notification", { recipientEmails: ["designer-a@example.com"] });
    expect((await getSiteSettings()).notification.recipientEmails).toEqual(["designer-a@example.com"]);
    await expectAppError(
      save("notification", { recipientEmails: ["customer-a@example.com"] }),
      "conflict",
      "重新选择",
    );
  });
});
