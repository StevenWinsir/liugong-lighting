/**
 * 第一层配置：环境变量。全仓库只有这个文件可以读取 process.env。
 *
 * 校验发生在进程启动时（调用 getEnv / assertRuntimeEnv），不在模块加载时，
 * 否则生产构建加载服务端模块就会因缺少某些密钥而失败。
 */
import { z } from "zod";

const EXAMPLE_MARKER = "请替换";
/** 只把邮件写入日志，不真正发送。生产环境禁止使用。 */
export const LOG_MAIL_URL = "log://";
/** 群消息只写入日志，不真正发送。生产环境禁止使用。 */
export const LOG_WEBHOOK_URL = "log://";

const encryptionKey = z.string().refine(
  (value) => {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
    return [16, 24, 32].includes(Buffer.from(value, "base64").length);
  },
  { error: "必须是 16、24 或 32 字节随机数的 Base64，可用 openssl rand -base64 32 生成" },
);

/** 邮件通道：log:// 只写日志；smtps:// 为 465 加密端口；smtp:// 只用于本机测试。 */
const mailUrl = z.string().refine(
  (value) => {
    if (value === LOG_MAIL_URL) return true;
    const url = URL.parse(value);
    return url !== null && /^smtps?:$/.test(url.protocol) && url.hostname !== "";
  },
  { error: `必须是 ${LOG_MAIL_URL} 或 smtps://账号:密码@主机:465` },
);

/** 本机地址：只用于开发和测试时连接替身程序。 */
const isLoopback = (url: URL) =>
  url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);

/** 存储桶域名。填本机 http 地址时，改用 npm run cos:local 启动的本机替身。 */
const bucketDomain = z.string().refine(
  (value) => {
    const url = URL.parse(value);
    return url !== null && value === url.origin && (url.protocol === "https:" || isLoopback(url));
  },
  { error: "必须是 https://域名，结尾不带斜杠；本机替身可用 http://127.0.0.1:端口" },
);

const region = z
  .string()
  .regex(/^[a-z]+(-[a-z0-9]+)+$/, { error: "必须是地域代码，例如 ap-guangzhou" });
const bucketName = z.string().regex(/^[a-z0-9][a-z0-9-]*-\d{5,}$/, {
  error: "必须是带 APPID 的完整名称，例如 liugong-private-1250000000",
});

const WECOM_WEBHOOK = "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=";
const webhookUrl = z.string().refine(
  (value) => {
    if (value === LOG_WEBHOOK_URL) return true;
    const url = URL.parse(value);
    return url !== null && (value.startsWith(WECOM_WEBHOOK) || isLoopback(url));
  },
  { error: `必须是 ${LOG_WEBHOOK_URL} 或以 ${WECOM_WEBHOOK} 开头的机器人地址` },
);

const envShape = z.object({
  APP_ENV: z.enum(["development", "staging", "production"], {
    error: "只能是 development、staging 或 production",
  }),
  APP_BASE_URL: z.url({
    protocol: /^https?$/,
    error: "必须是完整网址，例如 http://localhost:52888",
  }),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"], {
    error: "只能是 fatal、error、warn、info、debug 或 trace",
  }),
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "必须是 postgresql:// 开头的连接地址",
  }),
  NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: encryptionKey,
  BETTER_AUTH_SECRET: z.string().min(32, {
    error: "至少 32 个字符，可用 openssl rand -base64 32 生成",
  }),
  MAIL_PRIMARY_URL: mailUrl,
  MAIL_BACKUP_URL: mailUrl.optional(),
  MAIL_FROM: z.email({ error: "必须是邮箱地址，例如 no-reply@mail.example.com" }),
  INTERNAL_API_TOKEN: z.string().min(32, {
    error: "至少 32 个字符，可用 openssl rand -base64 32 生成",
  }),
  INTERNAL_API_URL: z
    .url({ protocol: /^http$/, error: "必须是本机地址，例如 http://127.0.0.1:52888" })
    .refine((value) => isLoopback(new URL(value)), { error: "必须是本机地址" })
    .optional(),
  COS_SECRET_ID: z.string(),
  COS_SECRET_KEY: z.string(),
  COS_REGION: region,
  COS_PUBLIC_BUCKET: bucketName,
  COS_PRIVATE_BUCKET: bucketName,
  COS_PUBLIC_DOMAIN: bucketDomain,
  COS_PRIVATE_DOMAIN: bucketDomain,
  WECOM_WEBHOOK_URL: webhookUrl,
  WECOM_OPS_WEBHOOK_URL: webhookUrl.optional(),
  BACKUP_CERT_FILE: z.string().startsWith("/", { error: "必须是完整路径，例如 /etc/liugong/backup.crt" }).optional(),
  BACKUP_COS_SECRET_ID: z.string().optional(),
  BACKUP_COS_SECRET_KEY: z.string().optional(),
  BACKUP_COS_REGION: region.optional(),
  BACKUP_COS_BUCKET: bucketName.optional(),
});

export type Env = z.infer<typeof envShape>;
type EnvName = keyof Env;

const SECRET_NAMES = [
  "DATABASE_URL",
  "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY",
  "BETTER_AUTH_SECRET",
  "MAIL_PRIMARY_URL",
  "MAIL_BACKUP_URL",
  "INTERNAL_API_TOKEN",
  "COS_SECRET_ID",
  "COS_SECRET_KEY",
  "WECOM_WEBHOOK_URL",
  "WECOM_OPS_WEBHOOK_URL",
  "BACKUP_COS_SECRET_ID",
  "BACKUP_COS_SECRET_KEY",
] as const satisfies readonly EnvName[];

/** 数据库备份需要的全部变量，要么都填，要么都不填（handoff 20.6）。 */
const BACKUP_NAMES = [
  "BACKUP_CERT_FILE",
  "BACKUP_COS_SECRET_ID",
  "BACKUP_COS_SECRET_KEY",
  "BACKUP_COS_REGION",
  "BACKUP_COS_BUCKET",
] as const satisfies readonly EnvName[];

/** 跨变量的检查，以及生产环境的额外检查（handoff 5.6、13.4）。 */
const checkedShape = envShape.superRefine((env, ctx) => {
  const reject = (name: EnvName, message: string) =>
    ctx.addIssue({ code: "custom", path: [name], message });
  if (env.COS_PUBLIC_BUCKET === env.COS_PRIVATE_BUCKET) {
    reject("COS_PRIVATE_BUCKET", "不能与 COS_PUBLIC_BUCKET 相同，否则客户资料会公开");
  }
  if (env.COS_PUBLIC_DOMAIN.startsWith("https:") !== env.COS_PRIVATE_DOMAIN.startsWith("https:")) {
    reject("COS_PRIVATE_DOMAIN", "两个存储桶域名必须同时使用真实域名，或同时使用本机替身");
  }
  // 外网入口的 Nginx 会拒绝内部接口，服务器上必须直接访问本机端口
  if (env.APP_ENV !== "development" && !env.INTERNAL_API_URL) {
    reject("INTERNAL_API_URL", "测试和生产环境必须填写，例如 http://127.0.0.1:52888");
  }
  const missing = BACKUP_NAMES.filter((name) => !env[name]);
  if (missing.length < BACKUP_NAMES.length) {
    for (const name of missing) reject(name, "备份的几项变量要一起填写");
  }
  if (env.BACKUP_COS_BUCKET && [env.COS_PUBLIC_BUCKET, env.COS_PRIVATE_BUCKET].includes(env.BACKUP_COS_BUCKET)) {
    reject("BACKUP_COS_BUCKET", "备份要放在单独的桶里");
  }
  if (env.APP_ENV !== "production") return;
  if (env.BACKUP_COS_REGION === env.COS_REGION) {
    reject("BACKUP_COS_REGION", "备份要放在与 COS_REGION 不同的地域");
  }
  if (!env.APP_BASE_URL.startsWith("https://")) {
    ctx.addIssue({ code: "custom", path: ["APP_BASE_URL"], message: "生产环境必须使用 https://" });
  }
  for (const name of SECRET_NAMES) {
    const value = decodeURIComponentSafe(env[name] ?? "");
    if (value.includes(EXAMPLE_MARKER) || value.includes("liugong-local")) {
      ctx.addIssue({ code: "custom", path: [name], message: "生产环境不能使用示例值" });
    }
  }
  for (const name of ["MAIL_PRIMARY_URL", "MAIL_BACKUP_URL"] as const) {
    if (env[name] === LOG_MAIL_URL) {
      ctx.addIssue({ code: "custom", path: [name], message: "生产环境不能使用日志通道" });
    } else if (env[name] && !env[name].startsWith("smtps://")) {
      ctx.addIssue({ code: "custom", path: [name], message: "生产环境必须使用 smtps:// 加密连接" });
    }
  }
  for (const name of ["COS_PUBLIC_DOMAIN", "COS_PRIVATE_DOMAIN"] as const) {
    if (!env[name].startsWith("https://")) reject(name, "生产环境不能使用本机替身");
  }
  for (const name of ["WECOM_WEBHOOK_URL", "WECOM_OPS_WEBHOOK_URL"] as const) {
    if (env[name] && !env[name].startsWith(WECOM_WEBHOOK)) {
      reject(name, "生产环境必须使用企业微信机器人地址");
    }
  }
});

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** 只包含变量名和原因，绝不包含变量的值。 */
export class EnvError extends Error {
  constructor(readonly problems: ReadonlyArray<{ name: string; reason: string }>) {
    super(
      [
        "环境变量校验未通过，进程拒绝启动：",
        ...problems.map(({ name, reason }) => `  - ${name}：${reason}`),
        "变量说明见 .env.example。",
      ].join("\n"),
    );
    this.name = "EnvError";
  }
}

type Source = Record<string, string | undefined>;

function parseWith<T>(schema: z.ZodType<T>, source: Source): T {
  // 空字符串按未填写处理
  const input = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value.trim() !== ""),
  );
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const problems = new Map<string, string>();
  for (const issue of result.error.issues) {
    const name = String(issue.path[0]);
    if (!problems.has(name)) problems.set(name, name in input ? issue.message : "缺少该变量");
  }
  throw new EnvError([...problems].map(([name, reason]) => ({ name, reason })));
}

export function parseEnv(source: Source): Env {
  return parseWith(checkedShape, source);
}

/** 构建阶段真正用到的变量：公开页面要读数据库，加密密钥会写入构建结果。 */
export function parseBuildEnv(source: Source) {
  return parseWith(
    envShape.pick({ DATABASE_URL: true, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: true }),
    source,
  );
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** 构建时只有部分变量，因此数据库连接单独取值，不触发整体校验。 */
export function getDatabaseUrl(): string {
  return parseWith(envShape.pick({ DATABASE_URL: true }), process.env).DATABASE_URL;
}

/** 公开桶的域名。构建时要写进页面里的图片地址，同样单独取值。 */
export function getPublicAssetDomain(): string {
  return parseWith(envShape.pick({ COS_PUBLIC_DOMAIN: true }), process.env).COS_PUBLIC_DOMAIN;
}

/** 日志级别在构建时可能没有，缺省为 info；运行时已由 getEnv 保证存在。 */
export function getLogLevel(): Env["LOG_LEVEL"] {
  const result = envShape.shape.LOG_LEVEL.safeParse(process.env.LOG_LEVEL);
  return result.success ? result.data : "info";
}

/** 是否为 next dev 启动的开发服务器 */
export const isDevServer = () => process.env.NODE_ENV === "development";

/** 网站地址，用于生成分享图等绝对地址。构建检查不强制要求它，发布脚本会加载完整配置。 */
export function getAppBaseUrl(): string | undefined {
  return envShape.shape.APP_BASE_URL.safeParse(process.env.APP_BASE_URL).data;
}

/** 备份的配置。没有配置时返回 null，由备份命令报错并告警，不影响网站启动。 */
export function getBackupConfig(env = getEnv()) {
  const { BACKUP_CERT_FILE, BACKUP_COS_SECRET_ID, BACKUP_COS_SECRET_KEY, BACKUP_COS_REGION, BACKUP_COS_BUCKET } = env;
  if (!BACKUP_CERT_FILE || !BACKUP_COS_SECRET_ID || !BACKUP_COS_SECRET_KEY || !BACKUP_COS_REGION || !BACKUP_COS_BUCKET) {
    return null;
  }
  return {
    certFile: BACKUP_CERT_FILE,
    secretId: BACKUP_COS_SECRET_ID,
    secretKey: BACKUP_COS_SECRET_KEY,
    region: BACKUP_COS_REGION,
    bucket: BACKUP_COS_BUCKET,
  };
}

export function assertBuildEnv(): void {
  parseBuildEnv(process.env);
}
