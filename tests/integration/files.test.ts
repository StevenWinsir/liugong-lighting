import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadLimits } from "@/config/limits";
import { uploadPolicy, uploadScenes } from "@/config/upload";
import { auditLogs, downloadLogs, fileDerivatives, files, workAssets, works } from "@/db/schema";
import {
  claimFiles,
  cleanUpFiles,
  completeUpload,
  createDownload,
  createThumbnail,
  createUpload,
  createUploadSchema,
  deleteFile,
  getFileStates,
  listFiles,
  processFile,
  removeUpload,
  renewUpload,
  runScheduledCleanup,
} from "@/modules/file";
import type { Actor } from "@/modules/identity";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { publicUrl } from "@/server/storage";
import { clientWith, uploadWith } from "../support/cos";
import { createStudio, resetDatabase } from "../support/factory";
import { cosServer, expectAppError } from "../support/integration";
import { executable, photo, samples } from "../support/samples";

const ip = "203.0.113.10";
let studio: Awaited<ReturnType<typeof createStudio>>;

beforeAll(() => cosServer.start());
beforeEach(async () => {
  await cosServer.reset();
  await resetDatabase();
  studio = await createStudio();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await cosServer.stop();
  await closeBoss();
  await closeDb();
});

type Scene = keyof typeof uploadScenes;
const request = (name: string, size: number, scene: Scene = "inquiryAttachment", draftId: string = randomUUID()) =>
  createUploadSchema.parse({ scene, draftId, name, size, modifiedAt: 1_700_000_000_000 });

const rowOf = async (id: string) =>
  (await getDb().select().from(files).where(eq(files.id, id)))[0];

/** 走完整的上传流程：申请、用临时凭证直传、通知完成、校验 */
async function upload(actor: Actor, name: string, body: Buffer, scene: Scene = "inquiryAttachment") {
  const ticket = await createUpload(actor, request(name, body.length, scene));
  await uploadWith(ticket, body);
  await completeUpload(actor, ticket.fileId);
  await processFile(ticket.fileId);
  return ticket;
}

describe("上传", () => {
  it("路径不含客户名和原始文件名，完成后内容与校验值一致", async () => {
    const { actor } = studio.customerA;
    const body = Buffer.concat([samples.dwg!, Buffer.alloc(100_000, 7)]);
    const ticket = await upload(actor, "滨江酒店-立面图.dwg", body);
    const row = await rowOf(ticket.fileId);
    expect(row).toMatchObject({ status: "available", originalName: "滨江酒店-立面图.dwg", bucket: "private" });
    expect(row!.objectKey).toMatch(/^development\/inquiryAttachment\/\d{6}\/[0-9a-f-]{36}\.dwg$/);
    expect(row!.checksum).toMatch(/^\d+$/);
    expect(readFileSync(cosServer.pathOf("private", row!.objectKey)).equals(body)).toBe(true);
  });

  // R4-T3
  it("R4-T3 可执行文件改名为 jpg：判为已拒绝，对象已删除，不能下载", async () => {
    const { actor } = studio.customerA;
    const ticket = await upload(actor, "现场照片.jpg", executable);
    expect(await getFileStates(actor, [ticket.fileId])).toEqual([
      {
        id: ticket.fileId,
        status: "rejected",
        rejectReason: expect.stringContaining("不是 jpg 格式"),
        hasThumbnail: false,
      },
    ]);
    expect(await cosServer.keys("private")).toEqual([]);
    await expectAppError(createDownload(actor, ticket.fileId, { mode: "attachment", ip }), "not_found");
  });

  // R4-T4
  it("R4-T4 临时凭证只能写自己的路径，不能写别处、不能读取和删除", async () => {
    const { customerA, customerB } = studio;
    const other = await upload(customerB.actor, "乙的图纸.pdf", samples.pdf!);
    const otherKey = (await rowOf(other.fileId))!.objectKey;
    const ticket = await createUpload(customerA.actor, request("甲的图纸.pdf", 64));
    const { cos, at, key } = clientWith(ticket);
    const denied = { statusCode: 403 };
    await expect(cos.putObject({ ...at, Key: otherKey, Body: "x" })).rejects.toMatchObject(denied);
    await expect(cos.putObject({ ...at, Key: `${key}.bak`, Body: "x" })).rejects.toMatchObject(denied);
    await expect(cos.multipartInit({ ...at, Key: otherKey })).rejects.toMatchObject(denied);
    await expect(cos.getObject({ ...at, Key: otherKey })).rejects.toMatchObject(denied);
    await expect(cos.headObject({ ...at, Key: otherKey })).rejects.toMatchObject(denied);
    await expect(cos.deleteObject({ ...at, Key: otherKey })).rejects.toMatchObject(denied);
    await expect(cos.getBucket({ ...at })).rejects.toMatchObject(denied);
    await expect(cos.putObject({ ...at, Key: key, Body: samples.pdf! })).resolves.toBeTruthy();
    // 自己刚传的也读不出来
    await expect(cos.getObject({ ...at, Key: key })).rejects.toMatchObject(denied);
  });

  it("临时凭证 30 分钟后失效，续签后仍是同一路径", async () => {
    const { customerA, customerB } = studio;
    const ticket = await createUpload(customerA.actor, request("a.pdf", 64));
    const { startTime, expiredTime } = ticket.target!.credential;
    expect(expiredTime - startTime).toBe(uploadPolicy.credentialTtlMinutes * 60);

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31 * 60_000 });
    await expect(uploadWith(ticket, samples.pdf!)).rejects.toMatchObject({ statusCode: 403 });
    await expectAppError(renewUpload(customerB.actor, ticket.fileId), "not_found");
    const credential = await renewUpload(customerA.actor, ticket.fileId);
    const renewed = { ...ticket, target: { ...ticket.target!, credential } };
    await expect(uploadWith(renewed, samples.pdf!)).resolves.toBeUndefined();
  });

  it("谎报上传完成、大小不一致时判为已拒绝", async () => {
    const { actor } = studio.customerA;
    const missing = await createUpload(actor, request("没传.pdf", 100));
    await completeUpload(actor, missing.fileId);
    await processFile(missing.fileId);
    expect(await rowOf(missing.fileId)).toMatchObject({
      status: "rejected",
      rejectReason: expect.stringContaining("没有收到"),
    });
    const wrong = await createUpload(actor, request("大小不对.pdf", 100));
    await uploadWith(wrong, samples.pdf!);
    await completeUpload(actor, wrong.fileId);
    await processFile(wrong.fileId);
    expect(await rowOf(wrong.fileId)).toMatchObject({
      status: "rejected",
      rejectReason: expect.stringContaining("大小"),
    });
    expect(await cosServer.keys("private")).toEqual([]);
  });

  it("重选同一文件时沿用原来的记录和路径；换一个人、换一个文件则不会", async () => {
    const { customerA, customerB } = studio;
    const first = await createUpload(customerA.actor, request("方案.zip", 5000));
    const again = await createUpload(customerA.actor, request("方案.zip", 5000));
    expect(again.fileId).toBe(first.fileId);
    expect(again.target!.key).toBe(first.target!.key);
    expect((await createUpload(customerB.actor, request("方案.zip", 5000))).fileId).not.toBe(first.fileId);
    expect((await createUpload(customerA.actor, request("方案.zip", 5001))).fileId).not.toBe(first.fileId);
  });

  it("已经传完、没来得及通知服务端的，重选后直接进入校验", async () => {
    const { actor } = studio.customerA;
    const input = request("a.pdf", samples.pdf!.length);
    const ticket = await createUpload(actor, input);
    await uploadWith(ticket, samples.pdf!);
    const again = await createUpload(actor, input);
    expect(again).toEqual({ fileId: ticket.fileId, status: "verifying" });
  });

  it("同一表单的数量上限，同时申请也绕不过", async () => {
    const { actor } = studio.customerA;
    const { maxCount } = uploadScenes.inquiryAttachment;
    const draftId = randomUUID();
    const results = await Promise.allSettled(
      Array.from({ length: maxCount + 3 }, (_, i) =>
        createUpload(actor, request(`${i}.pdf`, 64, "inquiryAttachment", draftId)),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(maxCount);
    // 另一张表单不受影响
    await expect(createUpload(actor, request("x.pdf", 64))).resolves.toBeTruthy();
  });

  it("申请上传按用户限流", async () => {
    const { actor } = studio.customerA;
    vi.spyOn(uploadLimits, "filesPerUserPerHour", "get" as never).mockReturnValue(2 as never);
    await createUpload(actor, request("1.pdf", 64));
    await createUpload(actor, request("2.pdf", 64));
    await expectAppError(createUpload(actor, request("3.pdf", 64)), "rate_limited", "过于频繁");
  });

  it("移除没传完的文件时，记录和残留分块一起清除；传完的保留 30 天", async () => {
    const { actor } = studio.customerA;
    const ticket = await createUpload(actor, request("大文件.zip", 50_000_000));
    const { cos, at, key } = clientWith(ticket);
    await cos.multipartInit({ ...at, Key: key });
    expect(await cosServer.pendingUploads("private")).toEqual([key]);
    await expectAppError(removeUpload(studio.customerB.actor, ticket.fileId), "not_found");
    await removeUpload(actor, ticket.fileId);
    expect(await cosServer.pendingUploads("private")).toEqual([]);
    expect(await rowOf(ticket.fileId)).toBeUndefined();

    const done = await upload(actor, "a.pdf", samples.pdf!);
    await removeUpload(actor, done.fileId);
    expect((await rowOf(done.fileId))!.deletedAt).toBeInstanceOf(Date);
    expect(await cosServer.keys("private")).toHaveLength(1);
  });

  it("存储服务不可用时给出中文提示", async () => {
    cosServer.offline = true;
    cosServer.disconnect();
    await expectAppError(
      createUpload(studio.customerA.actor, request("a.pdf", 64)),
      "unavailable",
      "暂时无法上传",
    );
  });
});

describe("图片处理", () => {
  it("客户照片：按方向转正，生成一张私有缩略图和占位图", async () => {
    const { actor } = studio.customerA;
    const ticket = await upload(actor, "现场.jpg", await photo());
    expect(await rowOf(ticket.fileId)).toMatchObject({
      status: "available",
      // 1200×800 的横图带“旋转 90 度”标记，转正后是竖图
      width: 800,
      height: 1200,
      placeholder: expect.stringMatching(/^data:image\/webp;base64,/),
    });
    const [thumbnail] = await getDb().select().from(fileDerivatives);
    expect(thumbnail).toMatchObject({ variant: "480.webp", bucket: "private", width: 480, height: 720 });
    expect(await cosServer.keys("public")).toEqual([]);
  });

  it("官网素材：四种宽度的 WebP 和 AVIF 放公开桶，去掉拍摄位置，重复执行结果不变", async () => {
    const { actor } = studio.admin;
    const original = await photo(4000, 3000);
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const ticket = await upload(actor, "夜景.jpg", original, "workAsset");
    const variants = await getDb().select().from(fileDerivatives).orderBy(fileDerivatives.width);
    expect(variants.map((variant) => variant.variant).sort()).toEqual(
      uploadPolicy.imageWidths.flatMap((width) => [`${width}.avif`, `${width}.webp`]).sort(),
    );
    for (const { objectKey, width, height } of variants) {
      const image = readFileSync(cosServer.pathOf("public", objectKey));
      const metadata = await sharp(image).metadata();
      expect(metadata).toMatchObject({ width, height });
      expect(metadata.exif).toBeUndefined();
      expect(metadata.orientation).toBeUndefined();
    }
    const response = await fetch(publicUrl(variants[0]!.objectKey));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("immutable");

    // 后台列表的小图取最小的一张
    const thumbnail = await createThumbnail(actor, ticket.fileId);
    const body = "body" in thumbnail ? thumbnail.body : Buffer.alloc(0);
    expect(await sharp(body).metadata()).toMatchObject({ format: "webp", width: 480 });

    // 任务重做：结论不变，不多出文件
    const keys = await cosServer.keys("public");
    await getDb().update(files).set({ status: "verifying" });
    await getDb().delete(fileDerivatives);
    await processFile(ticket.fileId);
    expect(await cosServer.keys("public")).toEqual(keys);
    expect(await getDb().select().from(fileDerivatives)).toHaveLength(variants.length);
  }, 60_000);

  it("小图不放大，最大一张就是原图宽度", async () => {
    const small = await sharp({
      create: { width: 700, height: 300, channels: 3, background: "white" },
    }).png().toBuffer();
    await upload(studio.admin.actor, "小图.png", small, "workAsset");
    const variants = await getDb().select().from(fileDerivatives);
    expect(variants.map(({ variant }) => variant).sort()).toEqual([
      "480.avif",
      "480.webp",
      "700.avif",
      "700.webp",
    ]);
  });

  it("官网 PDF 复制到公开桶", async () => {
    await upload(studio.admin.actor, "图纸.pdf", samples.pdf!, "workAsset");
    const [copy] = await getDb().select().from(fileDerivatives);
    expect(copy).toMatchObject({ variant: "original", bucket: "public" });
    const response = await fetch(publicUrl(copy!.objectKey));
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await response.arrayBuffer()).equals(samples.pdf!)).toBe(true);
  });

  it("只有开头像图片、内容损坏的判为已拒绝；像素过大的不解码", async () => {
    const { customerA, admin } = studio;
    const broken = await upload(customerA.actor, "坏图.jpg", samples.jpg!);
    expect(await rowOf(broken.fileId)).toMatchObject({
      status: "rejected",
      rejectReason: expect.stringContaining("损坏"),
    });
    const truncated = (await photo()).subarray(0, 1500);
    expect(await rowOf((await upload(customerA.actor, "半张.jpg", truncated)).fileId)).toMatchObject({
      status: "rejected",
    });
    const huge = await sharp({
      create: { width: 10_000, height: 9_000, channels: 3, background: "white" },
      limitInputPixels: false,
    }).png().toBuffer();
    expect(await rowOf((await upload(admin.actor, "超大.png", huge, "workAsset")).fileId)).toMatchObject({
      status: "rejected",
      rejectReason: expect.stringContaining("万像素"),
    });
    const scan = await upload(customerA.actor, "扫描图.png", huge);
    expect(await rowOf(scan.fileId)).toMatchObject({ status: "available", placeholder: null });
  }, 60_000);
});

describe("下载", () => {
  it("写下载记录，链接带中文文件名，内容正确", async () => {
    const { actor } = studio.customerA;
    const ticket = await upload(actor, "滨江酒店 立面图.pdf", samples.pdf!);
    const url = await createDownload(actor, ticket.fileId, { mode: "attachment", ip });
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain(
      `attachment; filename="file.pdf"; filename*=UTF-8''${encodeURIComponent("滨江酒店 立面图.pdf")}`,
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await response.arrayBuffer()).equals(samples.pdf!)).toBe(true);
    const logs = await getDb().select().from(downloadLogs);
    expect(logs).toEqual([
      expect.objectContaining({ fileId: ticket.fileId, fileName: "滨江酒店 立面图.pdf", userId: actor.userId, ip }),
    ]);
    // 预览在浏览器里打开；改掉链接里的参数后签名失效
    const inline = await createDownload(actor, ticket.fileId, { mode: "inline", ip });
    expect((await fetch(inline)).headers.get("content-disposition")).toMatch(/^inline/);
    expect((await fetch(inline.replace("inline", "attachment"))).status).toBe(403);
  });

  // R4-T5
  it("R4-T5 下载链接 5 分钟后失效", async () => {
    const { actor } = studio.customerA;
    const ticket = await upload(actor, "a.pdf", samples.pdf!);
    const url = await createDownload(actor, ticket.fileId, { mode: "attachment", ip });
    const now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: now + 4 * 60_000 });
    expect((await fetch(url)).status).toBe(200);
    vi.setSystemTime(now + 5 * 60_000 + 2_000);
    const expired = await fetch(url);
    expect(expired.status).toBe(403);
    expect(await expired.text()).toContain("Request has expired");
  });

  // R4-T6
  it("R4-T6 客户乙下载客户甲的文件：提示不存在，不产生链接和下载记录", async () => {
    const { customerA, customerB, designerA } = studio;
    const ticket = await upload(customerA.actor, "甲的照片.jpg", await photo());
    const headBefore = cosServer.requests.length;
    const warn = vi.spyOn(getLogger(), "warn");
    for (const mode of ["attachment", "inline"] as const) {
      await expectAppError(
        createDownload(customerB.actor, ticket.fileId, { mode, ip }),
        "not_found",
        "没有找到",
      );
    }
    await expectAppError(createThumbnail(customerB.actor, ticket.fileId), "not_found");
    expect(await getFileStates(customerB.actor, [ticket.fileId])).toEqual([]);
    await expectAppError(completeUpload(customerB.actor, ticket.fileId), "not_found");
    await expectAppError(removeUpload(customerB.actor, ticket.fileId), "not_found");
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ alert: "access_denied", userId: customerB.actor.userId }),
      expect.any(String),
    );
    expect(await getDb().select().from(downloadLogs)).toEqual([]);
    expect(cosServer.requests).toHaveLength(headBefore);

    // 询单附件本人和工作室成员可以看（12.2：设计师可查看全部询单）
    for (const { actor } of [customerA, designerA]) {
      await expect(createDownload(actor, ticket.fileId, { mode: "inline", ip })).resolves.toContain("http");
    }
    expect(await createThumbnail(customerA.actor, ticket.fileId)).toHaveProperty("body");
  });

  it("客户和设计师看不到作品素材、合同和成果，也不能上传这些", async () => {
    const { admin, customerA, designerA } = studio;
    const scenes = ["workAsset", "contractVoucher", "deliverableFinal", "deliverablePreview"] as const;
    for (const scene of scenes) {
      const ticket = await upload(admin.actor, "内部.pdf", samples.pdf!, scene);
      for (const { actor } of [customerA, designerA]) {
        await expectAppError(createDownload(actor, ticket.fileId, { mode: "attachment", ip }), "not_found");
        await expectAppError(createUpload(actor, request("a.pdf", 64, scene)), "not_found");
      }
    }
    await expectAppError(createUpload(designerA.actor, request("a.pdf", 64)), "not_found");
    await expectAppError(listFiles(customerA.actor, { page: 1 }), "not_found");
    await expectAppError(listFiles(designerA.actor, { page: 1 }), "not_found");
    await expectAppError(deleteFile(designerA.actor, randomUUID(), ip), "not_found");
  });

  it("没有校验通过的文件不能下载，也不能被业务引用", async () => {
    const { actor } = studio.customerA;
    const ticket = await createUpload(actor, request("a.pdf", samples.pdf!.length));
    await uploadWith(ticket, samples.pdf!);
    await completeUpload(actor, ticket.fileId);
    await expectAppError(createDownload(actor, ticket.fileId, { mode: "attachment", ip }), "not_found");
    const owner = { type: "inquiry", id: randomUUID() };
    const claim = (who: Actor) =>
      getDb().transaction((tx) =>
        claimFiles(tx, who, { fileIds: [ticket.fileId], scene: "inquiryAttachment", owner }),
      );
    await expectAppError(claim(actor), "conflict", "还没有通过校验");
    await processFile(ticket.fileId);
    await expectAppError(claim(studio.customerB.actor), "conflict");
    await claim(actor);
    expect(await rowOf(ticket.fileId)).toMatchObject({ ownerType: "inquiry", ownerId: owner.id });
    // 提交之后，上传人不能再自行移除
    await expectAppError(removeUpload(actor, ticket.fileId), "not_found");
  });

  it("校验通过后用没过期的凭证换掉内容：下载被停止并告警", async () => {
    const { actor } = studio.customerA;
    const ticket = await upload(actor, "a.pdf", samples.pdf!);
    await uploadWith(ticket, executable);
    const error = vi.spyOn(getLogger(), "error");
    await expectAppError(createDownload(actor, ticket.fileId, { mode: "attachment", ip }), "not_found");
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ alert: "file_tampered" }),
      expect.any(String),
    );
    expect(await rowOf(ticket.fileId)).toMatchObject({ status: "rejected" });
    expect(await cosServer.keys("private")).toEqual([]);
  });
});

describe("清理", () => {
  const age = (id: string, interval: string) =>
    getDb().update(files).set({ createdAt: sql`now() - ${interval}::interval` }).where(eq(files.id, id));

  // R4-T11
  it("R4-T11 只清理应清理的，输出清单", async () => {
    const { customerA, admin } = studio;
    const pending = async (name: string) => {
      const ticket = await createUpload(customerA.actor, request(name, 50_000_000));
      const { cos, at, key } = clientWith(ticket);
      await cos.multipartInit({ ...at, Key: key });
      return { id: ticket.fileId, key };
    };
    const stale = await pending("超时.zip");
    const fresh = await pending("还在传.zip");
    await age(stale.id, "25 hours");
    await age(fresh.id, "23 hours");

    const orphan = await upload(admin.actor, "没人用.pdf", samples.pdf!, "workAsset");
    const recent = await upload(admin.actor, "刚上传.pdf", samples.pdf!, "workAsset");
    const used = await upload(admin.actor, "作品在用.pdf", samples.pdf!, "workAsset");
    const removedLongAgo = await upload(customerA.actor, "删除很久.pdf", samples.pdf!);
    const removedRecently = await upload(customerA.actor, "刚删除.pdf", samples.pdf!);
    for (const { fileId } of [orphan, used]) await age(fileId, "8 days");
    await age(recent.fileId, "6 days");
    for (const [ticket, days] of [[removedLongAgo, 31], [removedRecently, 29]] as const) {
      await getDb()
        .update(files)
        .set({ deletedAt: sql`now() - make_interval(days => ${days})` })
        .where(eq(files.id, ticket.fileId));
    }
    const [work] = await getDb()
      .insert(works)
      .values({ slug: "w1", title: "作品", type: "design_work", buildingType: "hotel" })
      .returning();
    await getDb().insert(workAssets).values({
      workId: work!.id,
      deliverableType: "calculation",
      fileId: used.fileId,
      altText: "照度计算书",
      source: "自制",
      licenseNote: "自有",
    });
    await createDownload(admin.actor, orphan.fileId, { mode: "attachment", ip });
    // 数据库里没有记录的对象不归清理任务管
    await cosServer.put("private", "development/unknown.pdf", samples.pdf!);

    const hourly = await cleanUpFiles("unfinished");
    expect(hourly).toMatchObject({ deleted: 1, halted: false });
    expect(hourly.found).toEqual([
      { fileId: stale.id, objectKey: stale.key, scene: "inquiryAttachment", reason: "超时未完成" },
    ]);
    expect(await cosServer.pendingUploads("private")).toEqual([fresh.key]);

    const preview = await cleanUpFiles("expired", { dryRun: true });
    expect(preview.deleted).toBe(0);
    const daily = await cleanUpFiles("expired");
    expect(daily.found.map(({ fileId, reason }) => [fileId, reason]).sort()).toEqual(
      [
        [orphan.fileId, "无引用"],
        [removedLongAgo.fileId, "已删除"],
      ].sort(),
    );
    expect(daily.deleted).toBe(2);
    const left = (await getDb().select({ id: files.id }).from(files)).map(({ id }) => id);
    expect(left.sort()).toEqual(
      [fresh.id, recent.fileId, used.fileId, removedRecently.fileId].sort(),
    );
    const keys = await cosServer.keys("private");
    expect(keys).toContain("development/unknown.pdf");
    expect(keys).toHaveLength(4);
    // 公开桶里只剩仍在使用的两份副本，下载记录保留文件名
    expect(await cosServer.keys("public")).toHaveLength(2);
    expect(await getDb().select().from(downloadLogs)).toEqual([
      expect.objectContaining({ fileId: null, fileName: "没人用.pdf" }),
    ]);
    // 再跑一次没有可清理的
    expect(await cleanUpFiles("expired")).toMatchObject({ found: [], deleted: 0 });
  });

  it("R4-T11 超过 200 个时一个都不删，并报错进入失败队列", async () => {
    const { actor } = studio.customerA;
    const limit = uploadPolicy.cleanupMaxDeletesPerRun;
    const insert = (total: number) =>
      getDb().insert(files).values(
        Array.from({ length: total }, () => ({
          bucket: "private" as const,
          objectKey: `development/inquiryAttachment/202601/${randomUUID()}.pdf`,
          originalName: "a.pdf",
          extension: "pdf",
          size: 1,
          scene: "inquiryAttachment" as const,
          uploadedBy: actor.userId,
          ownerType: "draft",
          ownerId: randomUUID(),
          createdAt: sql`now() - interval '2 days'`,
        })),
      );
    await insert(limit + 1);
    await expect(runScheduledCleanup("unfinished")).rejects.toThrow("超过 200 个，一个都没有删除");
    expect(await getDb().$count(files)).toBe(limit + 1);
    // 正好 200 个时照常执行
    const [extra] = await getDb().select({ id: files.id }).from(files).limit(1);
    await getDb().delete(files).where(eq(files.id, extra!.id));
    await runScheduledCleanup("unfinished");
    expect(await getDb().$count(files)).toBe(0);
  }, 60_000);
});

describe("后台文件列表", () => {
  it("管理员可查看、筛选、删除；使用中的不能删，删除写入审计", async () => {
    const { admin, customerA } = studio;
    const mine = await upload(customerA.actor, "甲的照片.jpg", await photo());
    await upload(customerA.actor, "假图.jpg", executable);
    const { items, pageCount } = await listFiles(admin.actor, { page: 1 });
    expect(pageCount).toBe(1);
    expect(items).toHaveLength(2);
    expect(items.find(({ id }) => id === mine.fileId)).toMatchObject({
      name: "甲的照片.jpg",
      uploader: "客户甲",
      hasThumbnail: true,
      previewable: true,
      inUse: false,
    });
    expect(JSON.stringify(items)).not.toContain("development/");
    const rejected = await listFiles(admin.actor, { page: 1, status: "rejected" });
    expect(rejected.items.map(({ name }) => name)).toEqual(["假图.jpg"]);

    await deleteFile(admin.actor, mine.fileId, ip);
    expect((await listFiles(admin.actor, { page: 1 })).items).toHaveLength(1);
    await expectAppError(createDownload(customerA.actor, mine.fileId, { mode: "attachment", ip }), "not_found");
    const [log] = await getDb()
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, "file.deleted"), eq(auditLogs.objectId, mine.fileId)));
    expect(log).toMatchObject({ actorId: admin.actor.userId, ip });
  });
});
