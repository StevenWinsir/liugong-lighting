import { spawn, type ChildProcess } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { getDatabaseUrl } from "@/config/env";
import { notificationDeliveries, notifications } from "@/db/schema";
import { closeDb, getDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { createStudio, resetDatabase } from "../support/factory";
import { submit } from "../support/inquiries";
import { TestMailServer } from "../support/mail-server";
import { TestWebhook } from "../support/webhook";

/**
 * 停止 Worker 10 分钟再恢复（R8-T9）：期间不断有客户提交需求，恢复后逐条核对邮件和群消息，
 * 一条不少、一条不多。告警由部署演练检查。会清空数据库，只能连名字以 _test 结尾的库。
 * 运行前先构建，并把 MAIL_PRIMARY_URL、WECOM_WEBHOOK_URL 指向下面两个端口。
 * npx tsx tests/drills/worker-outage.ts --minutes 10 --out 结果.md
 */
const { values } = parseArgs({
  options: { minutes: { type: "string", default: "10" }, out: { type: "string" } },
});
const mailPort = 52_880;
const webhookPort = 52_881;
const outage = Number(values.minutes) * 60_000;
const [before, during] = [10, 60];

if (!new URL(getDatabaseUrl()).pathname.endsWith("_test")) throw new Error("只能连名字以 _test 结尾的库");

const lines: string[] = [];
const say = (text: string) => {
  lines.push(`- ${new Date().toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })} ${text}`);
  console.log(lines.at(-1));
};
const mail = new TestMailServer();
const webhook = new TestWebhook();
let worker: ChildProcess | undefined;

const startWorker = () =>
  spawn("/usr/bin/env", ["NODE_ENV=production", process.execPath, "dist/worker/index.mjs"], { stdio: "ignore" });
async function stopWorker() {
  if (!worker || worker.exitCode !== null) return;
  const stopped = new Promise((resolve) => worker!.once("exit", resolve));
  worker.kill("SIGTERM");
  await stopped;
}
async function waitFor(condition: () => Promise<boolean>, seconds: number) {
  const deadline = Date.now() + seconds * 1000;
  while (!(await condition())) {
    if (Date.now() > deadline) return false;
    await sleep(500);
  }
  return true;
}
const unsent = () => getDb().$count(notificationDeliveries, sql`${notificationDeliveries.status} <> 'sent'`);

try {
  await Promise.all([mail.start(mailPort), webhook.start(webhookPort)]);
  await resetDatabase();
  await createStudio();
  const submitted: { number: string; email: string }[] = [];
  const submitOne = async () => {
    const email = `outage-${submitted.length}@example.com`;
    submitted.push({ email, number: (await submit({ email }, { ip: `10.0.${submitted.length}.1` })).number });
  };

  worker = startWorker();
  for (let index = 0; index < before; index += 1) await submitOne();
  if (!(await waitFor(async () => mail.received.length >= 3, 60))) throw new Error("Worker 没有开始发送通知");
  say(`Worker 运行中，提交了 ${before} 条需求，刚发出几封邮件就停止它`);
  await stopWorker();
  const stoppedAt = Date.now();
  say(`Worker 已停止，还有 ${await unsent()} 条通知没有发出`);

  for (let index = 0; index < during; index += 1) {
    await submitOne();
    await sleep(Math.max(0, stoppedAt + (outage * (index + 1)) / during - Date.now()));
  }
  const [mailsBefore, messagesBefore] = [mail.received.length, webhook.received.length];
  const waiting = await unsent();
  say(`停止满 ${values.minutes} 分钟。期间又提交了 ${during} 条，全部成功；${waiting} 条通知排队等待`);

  worker = startWorker();
  const restartedAt = Date.now();
  const drained = await waitFor(async () => (await unsent()) === 0, 300);
  say(`Worker 恢复，${drained ? `${Math.round((Date.now() - restartedAt) / 1000)} 秒内全部发出` : "5 分钟后仍有没发出的"}`);
  // 再等一会儿，看有没有重复发送
  await sleep(20_000);

  const receipts = submitted.map(({ email }) => mail.received.filter(({ to }) => to === email).length);
  const messages = submitted.map(({ number }) => webhook.received.filter((text) => text.includes(number)).length);
  const inApp = await getDb().$count(notifications);
  const count = (items: number[], test: (item: number) => boolean) => items.filter(test).length;
  const result = [
    `| 客户回执邮件 | ${submitted.length} | ${mail.received.length} | ${count(receipts, (n) => n === 0)} | ${count(receipts, (n) => n > 1)} |`,
    `| 企业微信群消息 | ${submitted.length} | ${webhook.received.length} | ${count(messages, (n) => n === 0)} | ${count(messages, (n) => n > 1)} |`,
  ];
  const passed = drained && [...receipts, ...messages].every((n) => n === 1);
  const report = `# 停止 Worker ${values.minutes} 分钟后恢复（R8-T9）

${new Date().toISOString()}，本机，正式构建的 Worker，邮件和企业微信用替身。脚本：\`tests/drills/worker-outage.ts\`。

${lines.join("\n")}

| 通知 | 应发 | 实收 | 丢失 | 重复 |
|---|---|---|---|---|
${result.join("\n")}

停止前已发出邮件 ${mailsBefore} 封、群消息 ${messagesBefore} 条；工作室站内通知共 ${inApp} 条。

结论：${passed ? "没有丢失，没有重复" : "**不通过**"}。告警在部署演练中检查。
`;
  console.log(report);
  if (values.out) await writeFile(values.out, report);
  if (!passed) process.exitCode = 1;
} finally {
  await stopWorker();
  await Promise.all([mail.stop(), webhook.stop()]);
  await closeBoss();
  await closeDb();
}
