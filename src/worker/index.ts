import { workerRuntime } from "@/config/jobs";
import { closeDb } from "@/server/db";
import { recordHeartbeat } from "@/server/heartbeat";
import { getLogger } from "@/server/logger";
import { assertEnvOrExit } from "@/server/startup";

assertEnvOrExit("worker");
const logger = getLogger();

let beating: Promise<void> | undefined;

/** 数据库暂时不可用时只记日志，下一次心跳会自动恢复。 */
function beat(): void {
  beating ??= recordHeartbeat()
    .catch((error: unknown) => logger.warn({ err: error }, "写入心跳失败，稍后重试"))
    .finally(() => {
      beating = undefined;
    });
}

beat();
const timer = setInterval(beat, workerRuntime.heartbeatIntervalMs);

let stopping = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  // npm 和 systemd 可能各发一次信号，只处理第一次
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "收到停止信号，等待当前工作结束");
  setTimeout(() => {
    logger.error("等待超时，强制退出");
    process.exit(1);
  }, workerRuntime.shutdownTimeoutMs).unref();

  clearInterval(timer);
  await beating;
  await closeDb();
  logger.info("Worker 已正常退出");
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
