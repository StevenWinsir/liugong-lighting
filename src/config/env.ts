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
});

export type Env = z.infer<typeof envShape>;
type EnvName = keyof Env;

const SECRET_NAMES = [
  "DATABASE_URL",
  "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY",
  "BETTER_AUTH_SECRET",
  "MAIL_PRIMARY_URL",
  "MAIL_BACKUP_URL",
] as const satisfies readonly EnvName[];

/** 生产环境的额外检查（handoff 5.6、13.4）。 */
const productionShape = envShape.superRefine((env, ctx) => {
  if (env.APP_ENV !== "production") return;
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
  return parseWith(productionShape, source);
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

/** 日志级别在构建时可能没有，缺省为 info；运行时已由 getEnv 保证存在。 */
export function getLogLevel(): Env["LOG_LEVEL"] {
  const result = envShape.shape.LOG_LEVEL.safeParse(process.env.LOG_LEVEL);
  return result.success ? result.data : "info";
}

/** 网站地址，用于生成分享图等绝对地址。构建检查不强制要求它，发布脚本会加载完整配置。 */
export function getAppBaseUrl(): string | undefined {
  return envShape.shape.APP_BASE_URL.safeParse(process.env.APP_BASE_URL).data;
}

export function assertBuildEnv(): void {
  parseBuildEnv(process.env);
}
