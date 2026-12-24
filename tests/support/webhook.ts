import { createServer, type Server } from "node:http";

/** 企业微信群机器人的替身：记录收到的消息，可模拟限频 */
export class TestWebhook {
  readonly received: string[] = [];
  /** 模拟企业微信返回的错误码，0 为成功 */
  errcode = 0;
  #server: Server | undefined;

  async start(port: number): Promise<void> {
    this.#server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const { text } = JSON.parse(body) as { text: { content: string } };
        if (this.errcode === 0) this.received.push(text.content);
        // 与真实服务一致：出错时 HTTP 状态仍是 200
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ errcode: this.errcode, errmsg: this.errcode ? "limited" : "ok" }));
      });
    });
    await new Promise<void>((resolve, reject) => {
      this.#server!.once("error", reject).listen(port, "127.0.0.1", resolve);
    });
  }

  async stop(): Promise<void> {
    this.#server?.closeAllConnections();
    await new Promise((resolve) => (this.#server ? this.#server.close(resolve) : resolve(null)));
  }
}
