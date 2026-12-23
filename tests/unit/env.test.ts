import { describe, expect, it } from "vitest";
import { EnvError, parseBuildEnv, parseEnv } from "@/config/env";
import { testEnv } from "../support/env";

const valid = testEnv;
const production = {
  ...valid,
  APP_ENV: "production",
  APP_BASE_URL: "https://example.com",
  MAIL_PRIMARY_URL: "smtps://user:pw@smtp.example.com:465",
};

function problemsOf(source: Record<string, string | undefined>) {
  try {
    parseEnv(source);
  } catch (error) {
    if (error instanceof EnvError) return error;
    throw error;
  }
  throw new Error("预期校验失败，但通过了");
}

describe("环境变量校验", () => {
  it("全部正确时返回解析结果", () => {
    expect(parseEnv(valid)).toEqual(valid);
  });

  it.each(Object.keys(valid))("缺少 %s 时指出变量名", (name) => {
    const error = problemsOf({ ...valid, [name]: undefined });
    expect(error.problems).toEqual([{ name, reason: "缺少该变量" }]);
  });

  it("空字符串视为缺少，并一次列出全部问题", () => {
    const error = problemsOf({ ...valid, APP_ENV: " ", LOG_LEVEL: "loud" });
    expect(error.problems.map((problem) => problem.name).sort()).toEqual(["APP_ENV", "LOG_LEVEL"]);
  });

  it("提示中不出现变量的值", () => {
    const error = problemsOf({
      ...valid,
      DATABASE_URL: "mysql://app:s3cret-pw@db/app",
      NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: "too-short-secret",
    });
    expect(error.problems).toHaveLength(2);
    expect(error.message).not.toContain("s3cret-pw");
    expect(error.message).not.toContain("too-short-secret");
  });

  it("生产环境拒绝 http 地址和示例密钥", () => {
    const error = problemsOf({
      ...production,
      APP_BASE_URL: valid.APP_BASE_URL,
      DATABASE_URL: "postgresql://app:请替换@db/app",
    });
    expect(error.problems.map((problem) => problem.name).sort()).toEqual([
      "APP_BASE_URL",
      "DATABASE_URL",
    ]);
  });

  it("生产环境配置正确时通过", () => {
    expect(parseEnv(production).APP_ENV).toBe("production");
  });

  // R3-T11
  it.each(["MAIL_PRIMARY_URL", "MAIL_BACKUP_URL"])("生产环境 %s 用日志通道时拒绝启动", (name) => {
    expect(parseEnv({ ...valid, [name]: "log://" })).toHaveProperty(name, "log://");
    const error = problemsOf({ ...production, [name]: "log://" });
    expect(error.problems.map((problem) => problem.name)).toEqual([name]);
  });

  it("生产环境的邮件服务必须使用加密端口", () => {
    const error = problemsOf({ ...production, MAIL_PRIMARY_URL: "smtp://user:pw@smtp.example.com:25" });
    expect(error.problems.map((problem) => problem.name)).toEqual(["MAIL_PRIMARY_URL"]);
  });

  it("登录密钥过短时拒绝，且不显示内容", () => {
    const error = problemsOf({ ...valid, BETTER_AUTH_SECRET: "short-one" });
    expect(error.problems.map((problem) => problem.name)).toEqual(["BETTER_AUTH_SECRET"]);
    expect(error.message).not.toContain("short-one");
  });

  it("构建阶段只要求数据库连接和加密密钥", () => {
    const { DATABASE_URL, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY } = valid;
    expect(() => parseBuildEnv({ DATABASE_URL, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY })).not.toThrow();
    expect(() => parseBuildEnv({ DATABASE_URL })).toThrow(EnvError);
  });
});
