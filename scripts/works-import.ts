import { parseArgs } from "node:util";
import { findReviewer, importWork, prepareWorks, type UploadedFiles } from "@/modules/content";
import { closeDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { closeBoss } from "@/server/jobs";

const usage = `用法：npm run works:import -- --dir 目录 [--reviewer 管理员邮箱 --confirm]

录入作品：目录下每个子文件夹是一个作品，里面放 work.json 和素材，写法见 docs/works/README.md。
默认只检查不写入。核对后加 --confirm 录入，已有的作品整体替换为文件夹里的内容。
--reviewer  素材审核和评分记在这位管理员名下，录入时必填`;

/** 录入作品（handoff 9.9）。R6 有后台页面之前用它；只能在服务器上执行。 */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dir: { type: "string" },
      reviewer: { type: "string" },
      confirm: { type: "boolean", default: false },
    },
  });
  if (!values.dir || (values.confirm && !values.reviewer)) throw new AppError("invalid_input", usage);

  const works = await prepareWorks(values.dir);
  for (const { folder, manifest, warnings } of works) {
    console.log(`${folder}：${manifest.title}，素材 ${manifest.assets.length} 个，${manifest.publish ? "发布" : "不发布"}`);
    for (const warning of warnings) console.log(`  注意：${warning}`);
  }
  if (!values.confirm) {
    console.log(`共 ${works.length} 个，填写无误，没有写入。加 --reviewer 管理员邮箱 --confirm 执行录入。`);
    return;
  }
  const reviewerId = await findReviewer(values.reviewer!);
  const uploaded: UploadedFiles = new Map();
  for (const work of works) {
    const { created, published } = await importWork(work, { reviewerId, uploaded });
    console.log(`${work.folder}：${created ? "已新增" : "已更新"}，${published ? "已发布" : "未发布"}`);
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof AppError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await closeBoss();
  await closeDb();
}
