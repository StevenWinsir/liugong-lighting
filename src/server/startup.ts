import { EnvError, getEnv } from "@/config/env";
import { getLogger } from "./logger";

/** Web 与 Worker 启动时共用。环境变量不合格就退出，并列出变量名和原因。 */
export function assertEnvOrExit(processName: string): void {
  try {
    getEnv();
  } catch (error) {
    if (!(error instanceof EnvError)) throw error;
    process.stderr.write(`[${processName}] ${error.message}\n`);
    process.exit(1);
  }
  getLogger().info({ process: processName, pid: process.pid }, "环境变量校验通过，进程启动");
}
