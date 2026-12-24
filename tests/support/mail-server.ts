import { createServer, type Server, type Socket } from "node:net";

export type ReceivedMail = { from: string; to: string; subject: string; text: string };

/** 测试用的收件服务：实现发信所需的最少 SMTP 命令，把收到的邮件放进内存。 */
export class TestMailServer {
  readonly received: ReceivedMail[] = [];
  /** 拒收全部邮件，用来模拟邮件服务故障 */
  rejecting = false;
  #server: Server | undefined;
  readonly #sockets = new Set<Socket>();

  async start(port: number): Promise<number> {
    const server = createServer((socket) => this.#serve(socket));
    this.#server = server;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject).listen(port, "127.0.0.1", resolve);
    });
    const address = server.address();
    return typeof address === "object" && address ? address.port : port;
  }

  async stop(): Promise<void> {
    for (const socket of this.#sockets) socket.destroy();
    await new Promise((resolve) => (this.#server ? this.#server.close(resolve) : resolve(null)));
  }

  /** 某个收件人最近一封邮件。后台发的邮件先后不定，可以指定正文或标题要符合的内容 */
  latest(to: string, match = /(?:)/): ReceivedMail | undefined {
    return this.received.findLast(
      (mail) => mail.to === to && match.test(`${mail.subject}\n${mail.text}`),
    );
  }

  #serve(socket: Socket): void {
    this.#sockets.add(socket);
    socket.on("close", () => this.#sockets.delete(socket)).on("error", () => socket.destroy());
    socket.setEncoding("utf8");
    const reply = (line: string) => socket.write(`${line}\r\n`);
    let buffer = "";
    let recipients: string[] = [];
    let inData = false;

    reply("220 test");
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (;;) {
        const separator = inData ? "\r\n.\r\n" : "\r\n";
        const end = buffer.indexOf(separator);
        if (end < 0) return;
        const content = buffer.slice(0, end);
        buffer = buffer.slice(end + separator.length);
        if (inData) {
          inData = false;
          for (const to of recipients) this.received.push({ ...parseMessage(content), to });
          recipients = [];
          reply("250 ok");
          continue;
        }
        const command = content.slice(0, 4).toUpperCase();
        if (command === "MAIL" && this.rejecting) reply("451 temporarily unavailable");
        else if (command === "RCPT") {
          recipients.push(content.match(/<(.+?)>/)?.[1] ?? "");
          reply("250 ok");
        } else if (command === "DATA") {
          inData = true;
          reply("354 go ahead");
        } else if (command === "QUIT") {
          reply("221 bye");
          socket.end();
        } else reply("250 ok");
      }
    });
  }
}

const header = (source: string, name: string) =>
  source
    .replace(/\r\n[ \t]+/g, " ")
    .match(new RegExp(`^${name}: (.*)$`, "im"))?.[1]
    ?.trim() ?? "";

function decodeBody(body: string, encoding: string): string {
  if (encoding === "base64") return Buffer.from(body, "base64").toString("utf8");
  if (encoding !== "quoted-printable") return body;
  const bytes = body
    .replace(/=\r\n/g, "")
    .replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return Buffer.from(bytes, "latin1").toString("utf8");
}

const decodeHeader = (value: string) =>
  value
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?utf-8\?([BQ])\?(.*?)\?=/gi, (_, kind: string, text: string) =>
      kind.toUpperCase() === "B"
        ? Buffer.from(text, "base64").toString("latin1")
        : Buffer.from(decodeBody(text.replace(/_/g, " "), "quoted-printable")).toString("latin1"),
    );

function parseMessage(raw: string): Omit<ReceivedMail, "to"> {
  const message = raw.replace(/\r\n\.\./g, "\r\n.");
  const plain = message.split(/\r\n--[^\r\n]+\r\n/).find((part) => /^content-type: text\/plain/im.test(part));
  const part = plain ?? message;
  const bodyStart = part.indexOf("\r\n\r\n");
  const subject = header(message, "Subject");
  return {
    from: header(message, "From"),
    subject: /=\?utf-8/i.test(subject)
      ? Buffer.from(decodeHeader(subject), "latin1").toString("utf8")
      : subject,
    text: decodeBody(
      part.slice(bodyStart + 4),
      header(part.slice(0, bodyStart), "Content-Transfer-Encoding").toLowerCase(),
    ).trim(),
  };
}
