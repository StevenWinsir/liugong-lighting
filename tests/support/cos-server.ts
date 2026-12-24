import { createHash, createHmac, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Crc64 } from "./crc64";

/**
 * COS 替身：按 COS 的 XML 接口实现本项目用到的部分，供官方 SDK 真实连接。
 * 与真实服务一致的检查：请求签名（含主机名和有效期）、临时凭证的动作与路径范围、跨域规则、分块与 MD5。
 * 每个桶占一个端口。数据写在磁盘，重启后仍在；临时凭证在内存，重启后失效。
 */
type Kind = "private" | "public";
type Options = {
  directory: string;
  ports: Record<Kind, number>;
  buckets: Record<Kind, string>;
  region: string;
  secretId: string;
  secretKey: string;
  /** 允许跨域访问的网站地址 */
  origins: readonly string[];
};
type Statement = { action: string[]; effect: string; resource: string[] };
type Session = { secretKey: string; token: string; expiresAt: number; statements: Statement[] };
type ObjectMeta = { etag: string; contentType: string; cacheControl?: string; crc64?: string };

class CosError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string = code,
  ) {
    super(message);
  }
}

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");
const hmac = (key: string, text: string) => createHmac("sha1", key).update(text).digest("hex");
const encode = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const escapeXml = (text: string) =>
  text.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class TestCosServer {
  /** 断网：直接掐断全部连接 */
  offline = false;
  /** 每个上传请求额外等待的毫秒数，模拟慢网络 */
  delayMs = 0;
  /** 收到的每个完整分块，用来判断续传时有没有重复上传 */
  readonly parts: { key: string; partNumber: number; bytes: number }[] = [];
  /** 全部请求的方法、路径和结果 */
  readonly requests: { method: string; kind: Kind; key: string; query: string; status: number }[] = [];

  readonly #options: Options;
  readonly #sessions = new Map<string, Session>();
  readonly #servers: Server[] = [];
  readonly #sockets = new Set<Socket>();

  constructor(options: Options) {
    this.#options = options;
  }

  async start(): Promise<void> {
    for (const kind of ["private", "public"] as const) {
      await mkdir(this.#path(kind, "objects"), { recursive: true });
      await mkdir(this.#path(kind, "uploads"), { recursive: true });
      const server = createServer((request, response) => void this.#handle(kind, request, response));
      server.on("connection", (socket) => {
        if (this.offline) return socket.destroy();
        this.#sockets.add(socket);
        socket.on("close", () => this.#sockets.delete(socket));
      });
      // 大文件上传时间长，不能用默认的 5 分钟上限
      server.requestTimeout = 0;
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject).listen(this.#options.ports[kind], "127.0.0.1", resolve);
      });
      this.#servers.push(server);
    }
  }

  async stop(): Promise<void> {
    this.disconnect();
    await Promise.all(this.#servers.map((server) => new Promise((done) => server.close(done))));
  }

  /** 断开现有连接。配合 offline 模拟断网 */
  disconnect(): void {
    for (const socket of this.#sockets) socket.destroy();
  }

  /** 清空全部对象和未完成的上传 */
  async reset(): Promise<void> {
    this.offline = false;
    this.delayMs = 0;
    this.parts.length = 0;
    this.requests.length = 0;
    for (const kind of ["private", "public"] as const) {
      for (const folder of ["objects", "uploads"]) {
        await rm(this.#path(kind, folder), { recursive: true, force: true });
        await mkdir(this.#path(kind, folder), { recursive: true });
      }
    }
  }

  /** 桶里全部对象的路径 */
  async keys(kind: Kind): Promise<string[]> {
    const names = await readdir(this.#path(kind, "objects"));
    return names.filter((name) => !name.endsWith("#meta")).map(decodeURIComponent).sort();
  }

  /** 没有完成的分块上传 */
  async pendingUploads(kind: Kind): Promise<string[]> {
    const ids = await readdir(this.#path(kind, "uploads"));
    return ids.map((id) => this.#uploadKey(kind, id)).filter((key) => key !== null).sort();
  }

  /** 对象在磁盘上的位置 */
  pathOf(kind: Kind, key: string): string {
    return this.#path(kind, "objects", encodeURIComponent(key));
  }

  /** 绕过接口直接放入一个对象 */
  async put(kind: Kind, key: string, body: Uint8Array, contentType = "application/octet-stream") {
    writeFileSync(this.pathOf(kind, key), body);
    this.#writeMeta(kind, key, { etag: createHash("md5").update(body).digest("hex"), contentType });
  }

  #path(kind: Kind, ...rest: string[]): string {
    return join(this.#options.directory, kind, ...rest);
  }
  #readMeta(kind: Kind, key: string): ObjectMeta {
    return JSON.parse(readFileSync(`${this.pathOf(kind, key)}#meta`, "utf8")) as ObjectMeta;
  }
  #writeMeta(kind: Kind, key: string, meta: ObjectMeta): void {
    writeFileSync(`${this.pathOf(kind, key)}#meta`, JSON.stringify(meta));
  }
  #uploadKey(kind: Kind, uploadId: string): string | null {
    const file = this.#path(kind, "uploads", uploadId, "key");
    return /^[0-9a-f]+$/.test(uploadId) && existsSync(file) ? readFileSync(file, "utf8") : null;
  }

  async #handle(kind: Kind, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://cos");
    const key = decodeURIComponent(url.pathname.slice(1));
    response.setHeader("x-cos-request-id", randomBytes(8).toString("hex"));
    try {
      if (key === "_sts") return await this.#issueSession(request, response);
      this.#applyCors(request, response);
      if (request.method === "OPTIONS") return void response.writeHead(200).end();
      const action = actionOf(request, url.searchParams, key);
      this.#authorize(kind, request, url, action, key);
      if (request.method === "PUT" && this.delayMs) {
        await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      }
      await this.#execute(kind, action, key, url.searchParams, request, response);
    } catch (error) {
      const failure =
        error instanceof CosError ? error : new CosError(500, "InternalError", String(error));
      if (response.headersSent || response.destroyed) return void response.destroy();
      response.writeHead(failure.status, { "Content-Type": "application/xml" });
      response.end(
        request.method === "HEAD"
          ? undefined
          : `<?xml version='1.0' encoding='utf-8' ?><Error><Code>${failure.code}</Code><Message>${escapeXml(failure.message)}</Message></Error>`,
      );
    } finally {
      this.requests.push({
        method: request.method ?? "",
        kind,
        key,
        query: [...url.searchParams.keys()].filter((name) => !name.startsWith("q-")).join("&"),
        status: response.statusCode,
      });
    }
  }

  #applyCors(request: IncomingMessage, response: ServerResponse): void {
    const { origin } = request.headers;
    if (!origin || !this.#options.origins.includes(origin)) {
      if (request.method === "OPTIONS") throw new CosError(403, "AccessForbidden", "跨域规则不允许");
      return;
    }
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, HEAD, DELETE");
    response.setHeader("Access-Control-Expose-Headers", "ETag, x-cos-hash-crc64ecma, x-cos-request-id");
    response.setHeader("Access-Control-Max-Age", "600");
    const requested = request.headers["access-control-request-headers"];
    if (requested) response.setHeader("Access-Control-Allow-Headers", requested);
  }

  /** 代替腾讯云 STS：按传入的策略发一组临时密钥 */
  async #issueSession(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = JSON.parse((await readBody(request)).toString()) as {
      secretId: string;
      policy: { statement: Statement[] };
      durationSeconds: number;
    };
    if (body.secretId !== this.#options.secretId) throw new CosError(403, "AuthFailure");
    const id = `TMP${randomBytes(12).toString("hex")}`;
    const startTime = Math.floor(Date.now() / 1000);
    const session: Session = {
      secretKey: randomBytes(16).toString("hex"),
      token: randomBytes(24).toString("hex"),
      expiresAt: startTime + body.durationSeconds,
      statements: body.policy.statement,
    };
    this.#sessions.set(id, session);
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        startTime,
        expiredTime: session.expiresAt,
        credentials: {
          tmpSecretId: id,
          tmpSecretKey: session.secretKey,
          sessionToken: session.token,
        },
      }),
    );
  }

  /** 校验签名；临时凭证再校验动作和路径 */
  #authorize(kind: Kind, request: IncomingMessage, url: URL, action: string, key: string): void {
    // 公开桶允许匿名读取
    const isRead = action === "GetObject" || action === "HeadObject";
    const inQuery = url.searchParams.has("q-signature");
    const source = new URLSearchParams(
      inQuery ? url.search.slice(1) : (request.headers.authorization ?? ""),
    );
    const field = (name: string) => source.get(name) ?? "";
    const id = field("q-ak");
    if (!id) {
      if (kind === "public" && isRead) return;
      throw new CosError(403, "AccessDenied", "没有签名");
    }
    const session = this.#sessions.get(id);
    const secretKey = id === this.#options.secretId ? this.#options.secretKey : session?.secretKey;
    if (!secretKey) throw new CosError(403, "InvalidAccessKeyId");

    const now = Date.now() / 1000;
    const [start, end] = field("q-sign-time").split(";").map(Number) as [number, number];
    // 与真实服务一致：允许少量时钟误差
    if (now < start - 60 || now > end) throw new CosError(403, "AccessDenied", "Request has expired");

    const headerNames = field("q-header-list").split(";").filter(Boolean);
    const paramNames = field("q-url-param-list").split(";").filter(Boolean);
    const params = new Map([...url.searchParams].map(([name, value]) => [encode(name).toLowerCase(), value]));
    const pairs = (names: string[], read: (name: string) => string) =>
      names.map((name) => `${name}=${encode(read(name))}`).join("&");
    const format = [
      request.method?.toLowerCase(),
      `/${key}`,
      pairs(paramNames, (name) => params.get(name) ?? ""),
      pairs(headerNames, (name) => String(request.headers[decodeURIComponent(name)] ?? "")),
      "",
    ].join("\n");
    const signKey = hmac(secretKey, field("q-key-time"));
    const expected = hmac(signKey, ["sha1", field("q-sign-time"), sha1(format), ""].join("\n"));
    if (expected !== field("q-signature")) throw new CosError(403, "SignatureDoesNotMatch");
    // 改变下载文件名、类型的参数必须在签名范围内，否则拿到链接的人可以改写
    for (const name of params.keys()) {
      if (inQuery && name.startsWith("response-") && !paramNames.includes(name)) {
        throw new CosError(403, "AccessDenied", `参数 ${name} 未签名`);
      }
    }
    if (!session) return;

    const token = request.headers["x-cos-security-token"] ?? url.searchParams.get("x-cos-security-token");
    if (token !== session.token) throw new CosError(403, "InvalidToken");
    if (now > session.expiresAt) throw new CosError(403, "ExpiredToken");
    const target = action === "ListMultipartUploads" ? (url.searchParams.get("prefix") ?? "") : key;
    const bucket = this.#options.buckets[kind];
    const appId = bucket.slice(bucket.lastIndexOf("-") + 1);
    const resource = `qcs::cos:${this.#options.region}:uid/${appId}:${bucket}/${target}`;
    const allowed = session.statements.some(
      (statement) =>
        statement.effect === "allow" &&
        statement.action.includes(`name/cos:${action}`) &&
        statement.resource.includes(resource),
    );
    if (!allowed) throw new CosError(403, "AccessDenied", `临时凭证不允许 ${action} ${target}`);
  }

  async #execute(
    kind: Kind,
    action: string,
    key: string,
    params: URLSearchParams,
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const xml = (body: string) => {
      response.setHeader("Content-Type", "application/xml");
      response.end(`<?xml version='1.0' encoding='utf-8' ?>${body}`);
    };
    const uploadId = params.get("uploadId") ?? "";
    const folder = this.#path(kind, "uploads", uploadId);
    if (uploadId && this.#uploadKey(kind, uploadId) !== key) throw new CosError(404, "NoSuchUpload");
    const file = this.pathOf(kind, key);

    switch (action) {
      case "PutObject": {
        const copySource = request.headers["x-cos-copy-source"];
        const contentType = String(request.headers["content-type"] ?? "application/octet-stream");
        const cacheControl = request.headers["cache-control"];
        if (typeof copySource === "string") {
          const [host = "", ...rest] = decodeURIComponent(copySource).split("/");
          const from = host.startsWith(this.#options.buckets.private) || host.endsWith(String(this.#options.ports.private)) ? "private" : "public";
          const sourceKey = rest.join("/");
          if (!existsSync(this.pathOf(from, sourceKey))) throw new CosError(404, "NoSuchKey");
          await copyFile(this.pathOf(from, sourceKey), file);
          const meta = { ...this.#readMeta(from, sourceKey), contentType, cacheControl };
          this.#writeMeta(kind, key, meta);
          return xml(`<CopyObjectResult><ETag>"${meta.etag}"</ETag></CopyObjectResult>`);
        }
        const { etag } = await receive(request, file);
        this.#writeMeta(kind, key, { etag, contentType, cacheControl });
        response.setHeader("ETag", `"${etag}"`);
        return void response.end();
      }
      case "InitiateMultipartUpload": {
        const id = `${Date.now()}${randomBytes(12).toString("hex")}`;
        await mkdir(this.#path(kind, "uploads", id));
        writeFileSync(this.#path(kind, "uploads", id, "key"), key);
        writeFileSync(
          this.#path(kind, "uploads", id, "type"),
          String(request.headers["content-type"] ?? "application/octet-stream"),
        );
        return xml(
          `<InitiateMultipartUploadResult><Bucket>${this.#options.buckets[kind]}</Bucket><Key>${escapeXml(key)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
        );
      }
      case "UploadPart": {
        const partNumber = Number(params.get("partNumber"));
        const { etag, bytes } = await receive(request, join(folder, `${partNumber}.part`));
        writeFileSync(join(folder, `${partNumber}.etag`), etag);
        this.parts.push({ key, partNumber, bytes });
        response.setHeader("ETag", `"${etag}"`);
        return void response.end();
      }
      case "ListMultipartUploads": {
        const prefix = params.get("prefix") ?? "";
        const uploads = (await readdir(this.#path(kind, "uploads")))
          .map((id) => ({ id, key: this.#uploadKey(kind, id) }))
          .filter((upload) => upload.key?.startsWith(prefix));
        return xml(
          `<ListMultipartUploadsResult><Prefix>${escapeXml(prefix)}</Prefix><IsTruncated>false</IsTruncated>${uploads.map((upload) => `<Upload><Key>${escapeXml(upload.key!)}</Key><UploadId>${upload.id}</UploadId></Upload>`).join("")}</ListMultipartUploadsResult>`,
        );
      }
      case "ListParts": {
        const parts = await this.#parts(folder);
        return xml(
          `<ListPartsResult><Key>${escapeXml(key)}</Key><UploadId>${uploadId}</UploadId><IsTruncated>false</IsTruncated>${parts.map(({ number, etag, size }) => `<Part><PartNumber>${number}</PartNumber><ETag>"${etag}"</ETag><Size>${size}</Size></Part>`).join("")}</ListPartsResult>`,
        );
      }
      case "CompleteMultipartUpload": {
        const body = (await readBody(request)).toString();
        const wanted = [...body.matchAll(/<Part>([\s\S]*?)<\/Part>/g)].map(([, part]) => ({
          number: Number(/<PartNumber>(\d+)</.exec(part!)?.[1]),
          etag: /<ETag>(?:"|&quot;)?([0-9a-f]+)/.exec(part!)?.[1],
        }));
        const stored = new Map((await this.#parts(folder)).map((part) => [part.number, part.etag]));
        if (!wanted.length || wanted.some(({ number, etag }) => stored.get(number) !== etag)) {
          throw new CosError(400, "InvalidPart");
        }
        const target = `${file}.assembling`;
        for (const [index, { number }] of wanted.entries()) {
          await pipeline(
            createReadStream(join(folder, `${number}.part`)),
            createWriteStream(target, { flags: index ? "a" : "w" }),
          );
          await rm(join(folder, `${number}.part`));
        }
        await rename(target, file);
        const digest = createHash("md5").update(wanted.map(({ etag }) => etag).join("")).digest("hex");
        const etag = `${digest}-${wanted.length}`;
        this.#writeMeta(kind, key, { etag, contentType: readFileSync(join(folder, "type"), "utf8") });
        await rm(folder, { recursive: true });
        return xml(
          `<CompleteMultipartUploadResult><Location>${this.#options.buckets[kind]}/${escapeXml(key)}</Location><Key>${escapeXml(key)}</Key><ETag>"${etag}"</ETag></CompleteMultipartUploadResult>`,
        );
      }
      case "AbortMultipartUpload":
        await rm(folder, { recursive: true, force: true });
        return void response.writeHead(204).end();
      case "DeleteObject":
        await rm(file, { force: true });
        await rm(`${file}#meta`, { force: true });
        return void response.writeHead(204).end();
      case "HeadObject":
      case "GetObject":
        return this.#read(kind, key, params, request, response);
      default:
        throw new CosError(501, "NotImplemented", action);
    }
  }

  async #parts(folder: string) {
    const names = (await readdir(folder)).filter((name) => name.endsWith(".etag"));
    const parts = await Promise.all(
      names.map(async (name) => {
        const number = Number.parseInt(name, 10);
        const { size } = await stat(join(folder, `${number}.part`));
        return { number, etag: readFileSync(join(folder, name), "utf8"), size };
      }),
    );
    return parts.sort((a, b) => a.number - b.number);
  }

  async #read(
    kind: Kind,
    key: string,
    params: URLSearchParams,
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const file = this.pathOf(kind, key);
    if (!existsSync(file)) throw new CosError(404, "NoSuchKey");
    const { size } = await stat(file);
    const meta = this.#readMeta(kind, key);
    if (!meta.crc64) {
      const crc = new Crc64();
      for await (const chunk of createReadStream(file, { highWaterMark: 4 * 1024 * 1024 })) {
        crc.update(chunk as Buffer);
      }
      meta.crc64 = crc.digest();
      this.#writeMeta(kind, key, meta);
    }
    response.setHeader("ETag", `"${meta.etag}"`);
    response.setHeader("x-cos-hash-crc64ecma", meta.crc64);
    response.setHeader("Content-Type", params.get("response-content-type") ?? meta.contentType);
    response.setHeader("Accept-Ranges", "bytes");
    const cacheControl = params.get("response-cache-control") ?? meta.cacheControl;
    if (cacheControl) response.setHeader("Cache-Control", cacheControl);
    const disposition = params.get("response-content-disposition");
    if (disposition) response.setHeader("Content-Disposition", disposition);

    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (range && start >= size) throw new CosError(416, "InvalidRange");
    if (range) response.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    response.setHeader("Content-Length", size === 0 ? 0 : end - start + 1);
    response.writeHead(range ? 206 : 200);
    if (request.method === "HEAD" || size === 0) return void response.end();
    await pipeline(createReadStream(file, { start, end }), response);
  }
}

function actionOf(request: IncomingMessage, params: URLSearchParams, key: string): string {
  const has = (name: string) => params.has(name);
  switch (request.method) {
    case "HEAD":
      return "HeadObject";
    case "PUT":
      return has("partNumber") ? "UploadPart" : "PutObject";
    case "POST":
      return has("uploads") ? "InitiateMultipartUpload" : "CompleteMultipartUpload";
    case "DELETE":
      return has("uploadId") ? "AbortMultipartUpload" : "DeleteObject";
    case "GET":
      if (has("uploads")) return "ListMultipartUploads";
      if (has("uploadId")) return "ListParts";
      return key ? "GetObject" : "GetBucket";
    default:
      return "Unknown";
  }
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** 边收边写磁盘，收完整并核对 MD5 后才生效，中途断开不留下残缺内容 */
async function receive(request: IncomingMessage, target: string) {
  const md5 = createHash("md5");
  let bytes = 0;
  const temporary = `${target}.${randomBytes(4).toString("hex")}.tmp`;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      md5.update(chunk);
      bytes += chunk.length;
      done(null, chunk);
    },
  });
  try {
    await pipeline(request, meter, createWriteStream(temporary));
    const digest = md5.digest();
    const declared = request.headers["content-md5"];
    if (declared && declared !== digest.toString("base64")) throw new CosError(400, "BadDigest");
    await rename(temporary, target);
    return { etag: digest.toString("hex"), bytes };
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
