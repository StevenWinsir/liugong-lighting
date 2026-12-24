import { createHash } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP, twoFactor } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { getEnv } from "@/config/env";
import { loginLimits } from "@/config/limits";
import { site } from "@/config/site";
import { accounts, sessions, twoFactors, users, verifications } from "@/db/schema";
import { getDb, type Database } from "./db";
import { getLogger } from "./logger";
import { AUTH_COOKIE_PREFIX } from "./session-cookie";

const DAY = 86_400;
const HOUR = 3_600;

/** 验证码、设置密码链接等的标识只存哈希，数据库泄露也无法直接使用。 */
export const hashVerificationIdentifier = (identifier: string) =>
  createHash("sha256").update(identifier).digest("hex");

export const PASSWORD_TOKEN_PREFIX = "reset-password:";

/**
 * 登录实例。
 *
 * 不对外提供 Better Auth 自带的接口（没有 /api/auth 路由），所有登录动作都经过 identity 模块。
 * 这样注册、改资料等用不到的接口不会暴露，角色限制和限流也只有一处。
 * 代价是它自带的限流不生效，限流由 src/server/rate-limit 实现，同样存数据库。
 */
function createAuth(db: Database) {
  const env = getEnv();
  return betterAuth({
    appName: site.name,
    baseURL: env.APP_BASE_URL,
    secret: env.BETTER_AUTH_SECRET,
    telemetry: { enabled: false },
    rateLimit: { enabled: false },
    database: drizzleAdapter(db, {
      provider: "pg",
      transaction: true,
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
        twoFactor: twoFactors,
      },
    }),
    logger: {
      level: "warn",
      log: (level, message, ...details) =>
        getLogger()[level === "error" ? "error" : "warn"]({ details }, `登录组件：${message}`),
    },
    user: {
      additionalFields: {
        role: { type: "string", required: true, defaultValue: "customer", input: false },
        disabledAt: { type: "date", required: false, input: false },
      },
    },
    session: {
      expiresIn: loginLimits.customerSessionDays * DAY,
      // 自带的续期不分角色，会把员工的 12 小时延长到 30 天，因此关闭，由 identity 模块续期
      disableSessionRefresh: true,
      // “最近登录过”的判断不使用：员工会话只有 12 小时，客户没有密码
      freshAge: 0,
    },
    verification: { storeIdentifier: { hash: async (id) => hashVerificationIdentifier(id) } },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: loginLimits.staffPasswordMinLength,
      revokeSessionsOnPasswordReset: true,
    },
    advanced: {
      cookiePrefix: AUTH_COOKIE_PREFIX,
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: ["x-real-ip"] },
      // httpOnly、sameSite=lax、https 时 secure 均为默认值，写明以免升级后变化
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
      useSecureCookies: env.APP_BASE_URL.startsWith("https://"),
    },
    databaseHooks: {
      session: {
        create: {
          // 所有登录方式都会经过这里：停用的账号不建立会话，员工会话只有 12 小时
          before: async (session) => {
            const [user] = await db
              .select({ role: users.role, disabledAt: users.disabledAt })
              .from(users)
              .where(eq(users.id, session.userId));
            if (user?.disabledAt) return false;
            if (!user || user.role === "customer") return;
            return {
              data: { expiresAt: new Date(Date.now() + loginLimits.staffSessionHours * HOUR * 1000) },
            };
          },
        },
      },
    },
    plugins: [
      emailOTP({
        otpLength: loginLimits.codeLength,
        expiresIn: loginLimits.codeTtlMinutes * 60,
        allowedAttempts: loginLimits.codeMaxAttempts,
        storeOTP: "hashed",
        changeEmail: { enabled: true },
        // 验证码由 identity 模块生成后自己发送，才能在发送失败时如实提示用户
        sendVerificationOTP: async () => {
          throw new Error("验证码不经过此处发送");
        },
      }),
      twoFactor({
        issuer: site.name,
        twoFactorCookieMaxAge: loginLimits.twoFactorStepMinutes * 60,
        accountLockout: {
          maxFailedAttempts: loginLimits.staffMaxFailures,
          durationSeconds: loginLimits.staffLockMinutes * 60,
        },
      }),
    ],
  });
}

type Auth = ReturnType<typeof createAuth>;
const holder = globalThis as typeof globalThis & {
  __liugongAuth?: { db: Database; auth: Auth };
};

/** 惰性创建：模块加载和构建时不读取密钥。数据库连接重建后随之重建。 */
export function getAuth(): Auth {
  const db = getDb();
  if (holder.__liugongAuth?.db !== db) holder.__liugongAuth = { db, auth: createAuth(db) };
  return holder.__liugongAuth.auth;
}
