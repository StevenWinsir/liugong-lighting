/** 测试用的环境变量。都是固定的假值，只在测试中使用。 */
export const testMailPort = 52_890;
export const testHelperPort = 52_891;

export const testEnv = {
  APP_ENV: "development",
  APP_BASE_URL: "http://localhost:52888",
  LOG_LEVEL: "info",
  DATABASE_URL: "postgresql://app:s3cret-pw@127.0.0.1:5432/app",
  NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  BETTER_AUTH_SECRET: "test-only-auth-secret-0123456789abcdef",
  MAIL_PRIMARY_URL: `smtp://127.0.0.1:${testMailPort}`,
  MAIL_FROM: "no-reply@mail.example.com",
};
