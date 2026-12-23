import { describe, expect, it } from "vitest";
import { EnvError, parseBuildEnv, parseEnv } from "@/config/env";

const KEY = Buffer.alloc(32, 7).toString("base64");
const valid = {
  APP_ENV: "development",
  APP_BASE_URL: "http://localhost:52888",
  LOG_LEVEL: "info",
  DATABASE_URL: "postgresql://app:s3cret-pw@127.0.0.1:5432/app",
  NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: KEY,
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
      ...valid,
      APP_ENV: "production",
      DATABASE_URL: "postgresql://app:请替换@db/app",
    });
    expect(error.problems.map((problem) => problem.name).sort()).toEqual([
      "APP_BASE_URL",
      "DATABASE_URL",
    ]);
  });

  it("生产环境配置正确时通过", () => {
    const production = { ...valid, APP_ENV: "production", APP_BASE_URL: "https://example.com" };
    expect(parseEnv(production).APP_ENV).toBe("production");
  });

  it("构建阶段只要求数据库连接和加密密钥", () => {
    const { DATABASE_URL, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY } = valid;
    expect(() => parseBuildEnv({ DATABASE_URL, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY })).not.toThrow();
    expect(() => parseBuildEnv({ DATABASE_URL })).toThrow(EnvError);
  });
});
