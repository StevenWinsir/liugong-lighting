import { createServer } from "node:http";
import { z } from "zod";
import { getDatabaseUrl } from "@/config/env";
import { closeDb } from "@/server/db";
import { closeBoss } from "@/server/jobs";
import { createCosServer } from "./cos";
import { testHelperPort, testMailPort, testWebhookPort } from "./env";
import { contentActions, prepareSite } from "./e2e-content";
import { createFailedDelivery, createUser, resetDatabase } from "./factory";
import { TestMailServer } from "./mail-server";
import { TestWebhook } from "./webhook";

/**
 * 端到端测试的辅助服务：代替邮件服务、COS 和企业微信，并按测试的要求写入数据。
 * 启动时清空业务数据，因此只允许连接名称以 _test 结尾的数据库。
 */
const database = new URL(getDatabaseUrl()).pathname.slice(1);
if (!database.endsWith("_test")) {
  throw new Error(
    `端到端测试会清空数据，只允许使用名称以 _test 结尾的数据库，当前为 ${database}。用法见 README。`,
  );
}

const newUser = z.object({
  email: z.string(),
  role: z.enum(["customer", "designer", "admin"]),
  name: z.string().optional(),
  twoFactorEnabled: z.boolean().optional(),
});

const mail = new TestMailServer();
const cos = createCosServer("e2e");
const webhook = new TestWebhook();
await Promise.all([resetDatabase(), cos.reset()]);
await Promise.all([mail.start(testMailPort), cos.start(), webhook.start(testWebhookPort)]);
await prepareSite();
// 本机传输太快，来不及测暂停和断网，每个上传请求固定慢一点
cos.delayMs = 400;

const server = createServer((request, response) => {
  const reply = (body: unknown) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(body ?? null));
  };
  const { pathname, searchParams } = new URL(request.url ?? "/", "http://helper");
  if (pathname === "/mail") {
    const match = new RegExp(searchParams.get("match") ?? "", "m");
    return reply(mail.latest(searchParams.get("to") ?? "", match));
  }
  if (pathname === "/wecom") return reply(webhook.received);
  if (pathname === "/parts") {
    const key = searchParams.get("key");
    return reply(cos.parts.filter((part) => part.key === key).map(({ partNumber }) => partNumber));
  }
  if (pathname === "/failed-delivery") {
    return void createFailedDelivery(searchParams.get("to") ?? "").then(() => reply("ok"));
  }
  const contentAction = contentActions[pathname.replace("/content/", "")];
  if (pathname !== "/users" && !contentAction) return reply("ok");
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    if (contentAction) {
      return void contentAction(JSON.parse(body)).then(reply, (error: unknown) => {
        response.statusCode = 500;
        reply({ error: String(error) });
      });
    }
    createUser(newUser.parse(JSON.parse(body))).then(
      ({ id }) => reply({ id }),
      () => {
        response.statusCode = 500;
        reply({ error: "写入测试用户失败" });
      },
    );
  });
}).listen(testHelperPort, "127.0.0.1");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close();
    void Promise.all([mail.stop(), cos.stop(), webhook.stop()])
      .then(closeBoss)
      .then(closeDb);
  });
}
