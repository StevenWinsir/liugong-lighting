import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { importWork, prepareWorks } from "@/modules/content";

type Json = Record<string, unknown>;

const image = (color: string, width = 600, height = 400) =>
  sharp({ create: { width, height, channels: 3, background: color } });

/** 建一个录入目录，里面有一套小尺寸的共用素材。 */
export async function createWorksRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "liugong-works-"));
  const shared = join(root, "_files");
  await mkdir(shared);
  await Promise.all([
    image("#102040").jpeg().toFile(join(shared, "night.jpg")),
    image("#a0c0e0").jpeg().toFile(join(shared, "day.jpg")),
    image("#ffffff", 1200, 800).png().toFile(join(shared, "layout.png")),
    writeFile(join(shared, "brochure.pdf"), "%PDF-1.7\n测试方案册\n"),
    writeFile(join(shared, "consent.pdf"), "%PDF-1.7\n测试授权书\n"),
  ]);
  return root;
}

export const asset = (file: string, type: string, extra: Json = {}): Json => ({
  file: `../_files/${file}`,
  type,
  alt: `${type} 测试图`,
  source: "测试程序生成",
  license: "仅供测试",
  aiGenerated: false,
  reviewed: true,
  ...extra,
});

export const passingScore = {
  rendering: 4,
  logic: 5,
  drawings: 4,
  consistency: 4,
  standards: 4,
  layout: 4,
  legal: 5,
};

/** 一份可以发布的设计作品。 */
export const designWork = (slug: string, extra: Json = {}): Json => ({
  slug,
  title: `测试作品 ${slug}`,
  type: "design_work",
  buildingType: "hotel",
  summary: "竖向石材洗墙，檐口线性勾勒。",
  body: "业主关心夜间效果，灯光不能照进客房。",
  designPoints: ["客房侧灯具加遮光件"],
  featured: true,
  publish: true,
  deliverables: [{ name: "立面灯位图", count: 4 }],
  assets: [
    asset("night.jpg", "rendering", { placement: "cover" }),
    asset("layout.png", "fixture_layout", { drawingNumber: "ZM-201", title: "正立面灯具布置图" }),
  ],
  score: passingScore,
  ...extra,
});

/** 一份已授权的真实项目。 */
export const realProject = (slug: string, extra: Json = {}): Json =>
  designWork(slug, {
    title: `测试项目 ${slug}`,
    type: "real_project",
    featured: false,
    location: "测试市",
    year: 2025,
    clientName: "测试客户",
    authorizations: [{ licensor: "测试客户", scope: "网站展示", validFrom: "2025-01-01" }],
    ...extra,
  });

export async function writeWork(root: string, folder: string, manifest: Json): Promise<void> {
  await mkdir(join(root, folder), { recursive: true });
  await writeFile(join(root, folder, "work.json"), JSON.stringify(manifest));
}

/** 在一个新目录里写好这些作品并录入。 */
export async function importWorks(reviewerId: string, ...manifests: Json[]): Promise<void> {
  const root = await createWorksRoot();
  await Promise.all(manifests.map((item, index) => writeWork(root, `work-${index}`, item)));
  const uploaded = new Map();
  for (const work of await prepareWorks(root)) await importWork(work, { reviewerId, uploaded });
}
