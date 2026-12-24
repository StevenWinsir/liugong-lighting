import { workerRuntime } from "@/config/jobs";
import { closeDb } from "@/server/db";
import { recordHeartbeat } from "@/server/heartbeat";
import { closeBoss, startWorker } from "@/server/jobs";
import { getLogger } from "@/server/logger";
import { assertEnvOrExit } from "@/server/startup";
import { handlers } from "./handlers";

assertEnvOrExit("worker");
const logger = getLogger();

/** 任务系统启动后才有值。停止函数：不再领取新任务，等当前任务结束 */
let stopWorker: (() => Promise<void>) | undefined;
let stopping = false;

let beating: Promise<void> | undefined;

/** 数据库暂时不可用时只记日志，下一次心跳会自动恢复。能领取任务之后才开始报告心跳。 */
function beat(): void {
  if (!stopWorker) return;
  beating ??= recordHeartbeat()
    .catch((error: unknown) => logger.warn({ err: error }, "写入心跳失败，稍后重试"))
    .finally(() => {
      beating = undefined;
    });
}

/** 数据库还没就绪时反复尝试，不退出；此时没有心跳，就绪检查会报告异常。 */
async function start(): Promise<void> {
  while (!stopping && !stopWorker) {
    try {
      stopWorker = await startWorker(handlers);
      logger.info("开始领取任务");
      beat();
    } catch (error) {
      logger.error({ err: error }, "任务系统启动失败，稍后重试。首次部署请先执行 npm run db:migrate");
      await new Promise((resolve) => setTimeout(resolve, workerRuntime.startRetryMs));
    }
  }
}

const starting = start();
const timer = setInterval(beat, workerRuntime.heartbeatIntervalMs);

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  // npm 和 systemd 可能各发一次信号，只处理第一次
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "收到停止信号，等待当前工作结束");
  setTimeout(() => {
    logger.error("等待超时，强制退出，没做完的任务会自动重做");
    process.exit(1);
  }, workerRuntime.shutdownTimeoutMs).unref();

  clearInterval(timer);
  await starting;
  await stopWorker?.();
  await beating;
  await closeBoss();
  await closeDb();
  logger.info("Worker 已正常退出");
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
