/** 测试用的环境变量。都是固定的假值，只在测试中使用。 */
export const testMailPort = 52_890;
export const testHelperPort = 52_891;
/** COS 替身：私有桶、公开桶各占一个端口，浏览器会按不同来源处理，跨域规则也能测到 */
export const testCosPorts = { private: 52_892, public: 52_893 };
export const testWebhookPort = 52_894;

export const testEnv = {
  APP_ENV: "development",
  APP_BASE_URL: "http://localhost:52888",
  LOG_LEVEL: "info",
  DATABASE_URL: "postgresql://app:s3cret-pw@127.0.0.1:5432/app",
  NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  BETTER_AUTH_SECRET: "test-only-auth-secret-0123456789abcdef",
  MAIL_PRIMARY_URL: `smtp://127.0.0.1:${testMailPort}`,
  MAIL_FROM: "no-reply@mail.example.com",
  INTERNAL_API_TOKEN: "test-only-internal-token-0123456789",
  COS_SECRET_ID: "test-only-cos-id",
  COS_SECRET_KEY: "test-only-cos-key",
  COS_REGION: "ap-guangzhou",
  COS_PUBLIC_BUCKET: "liugong-public-1250000000",
  COS_PRIVATE_BUCKET: "liugong-private-1250000000",
  COS_PUBLIC_DOMAIN: `http://127.0.0.1:${testCosPorts.public}`,
  COS_PRIVATE_DOMAIN: `http://127.0.0.1:${testCosPorts.private}`,
  WECOM_WEBHOOK_URL: `http://127.0.0.1:${testWebhookPort}/wecom`,
};

/** 生产环境必须是真实服务的地址，这里只检查格式，不会连接 */
export const productionEnv = {
  ...testEnv,
  APP_ENV: "production",
  APP_BASE_URL: "https://example.com",
  MAIL_PRIMARY_URL: "smtps://user:pw@smtp.example.com:465",
  INTERNAL_API_URL: "http://127.0.0.1:52888",
  COS_PUBLIC_DOMAIN: "https://static.example.com",
  COS_PRIVATE_DOMAIN: "https://files.example.com",
  WECOM_WEBHOOK_URL: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test",
};
