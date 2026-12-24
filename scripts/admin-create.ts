import { parseArgs } from "node:util";
import { loginLimits } from "@/config/limits";
import { memberSchema, provisionAdmin } from "@/modules/identity";
import { closeDb } from "@/server/db";
import { AppError } from "@/server/errors";

const usage = `用法：npm run admin:create -- --email 邮箱 --name 姓名 [--reset-two-factor]

创建管理员，并显示一次性的设置密码链接。邮箱已是管理员时，只重新生成链接。
--reset-two-factor  管理员手机丢失且没有备用码时使用，清除原来的两步验证。`;

/** 创建首个管理员（handoff 13.2）。只能在服务器上执行，网页没有对应入口。 */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      name: { type: "string" },
      "reset-two-factor": { type: "boolean", default: false },
    },
  });
  const parsed = memberSchema.safeParse({ ...values, role: "admin" });
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `  - ${issue.message}`);
    throw new AppError("invalid_input", `${problems.join("\n")}\n\n${usage}`);
  }
  const { created, url } = await provisionAdmin(parsed.data, {
    resetTwoFactor: values["reset-two-factor"],
  });
  console.log(created ? "管理员已创建。" : "该管理员已存在，之前的链接已作废。");
  console.log(
    `请在浏览器打开下面的链接设置密码，${loginLimits.staffInviteHours} 小时内有效，只能使用一次，不要转发给别人：\n`,
  );
  console.log(url);
}

try {
  await main();
} catch (error) {
  if (!(error instanceof AppError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
