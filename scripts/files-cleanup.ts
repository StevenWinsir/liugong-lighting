import { parseArgs } from "node:util";
import { z } from "zod";
import { uploadPolicy } from "@/config/upload";
import { cleanUpFiles } from "@/modules/file";
import { closeDb } from "@/server/db";

const usage = `用法：npm run files:cleanup -- --plan unfinished|expired [--limit 数量] [--confirm]

列出符合清理条件的文件。默认只看不删，核对清单后加 --confirm 才会删除，删除后不能恢复。
--plan   unfinished 超过 ${uploadPolicy.unfinishedUploadTtlHours} 小时没传完的；expired 无引用和已过保留期的
--limit  本次允许删除的上限，默认 ${uploadPolicy.cleanupMaxDeletesPerRun}。定时清理因数量过多停下时，核对后用它放宽`;

/** 人工清理文件（handoff 14.6）。规则与定时任务完全相同，只能在服务器上执行。 */
const { values } = parseArgs({
  options: {
    plan: { type: "string" },
    limit: { type: "string" },
    confirm: { type: "boolean", default: false },
  },
});
const parsed = z
  .object({
    plan: z.enum(["unfinished", "expired"]),
    limit: z.coerce.number().int().min(1).default(uploadPolicy.cleanupMaxDeletesPerRun),
    confirm: z.boolean(),
  })
  .safeParse(values);

if (!parsed.success) {
  console.error(usage);
  process.exitCode = 1;
} else {
  const { plan, limit, confirm } = parsed.data;
  try {
    const report = await cleanUpFiles(plan, { limit, dryRun: !confirm });
    for (const { reason, scene, fileId, objectKey } of report.found) {
      console.log([reason, scene, fileId, objectKey].join("\t"));
    }
    if (report.halted) {
      console.error(`超过 ${limit} 个，一个都没有删除。清单只列出一部分，核对后用 --limit 放宽。`);
      process.exitCode = 1;
    } else {
      console.log(
        confirm
          ? `共 ${report.found.length} 个，已删除 ${report.deleted} 个。`
          : `共 ${report.found.length} 个，没有删除。确认无误后加 --confirm 执行。`,
      );
    }
  } finally {
    await closeDb();
  }
}
