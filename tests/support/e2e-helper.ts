import { createServer } from "node:http";
import { z } from "zod";
import { getDatabaseUrl } from "@/config/env";
import { closeDb } from "@/server/db";
import { testHelperPort, testMailPort } from "./env";
import { createUser, resetDatabase } from "./factory";
import { TestMailServer } from "./mail-server";

/**
 * 端到端测试的辅助服务：收下网站发出的邮件，并按测试的要求写入用户。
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
await resetDatabase();
await mail.start(testMailPort);

const server = createServer((request, response) => {
  const reply = (body: unknown) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(body ?? null));
  };
  const { pathname, searchParams } = new URL(request.url ?? "/", "http://helper");
  if (pathname === "/mail") return reply(mail.latest(searchParams.get("to") ?? ""));
  if (pathname !== "/users") return reply("ok");
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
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
    void mail.stop().then(closeDb);
  });
}
