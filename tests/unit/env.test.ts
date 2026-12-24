import { describe, expect, it } from "vitest";
import { EnvError, getBackupConfig, parseBuildEnv, parseEnv } from "@/config/env";
import { productionEnv, testEnv } from "../support/env";

const valid = testEnv;
const production = productionEnv;
const namesOf = (source: Record<string, string | undefined>) =>
  problemsOf(source).problems.map((problem) => problem.name);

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

  it("两个存储桶不能相同，也不能一个用真实域名一个用本机替身", () => {
    expect(namesOf({ ...valid, COS_PRIVATE_BUCKET: valid.COS_PUBLIC_BUCKET })).toEqual([
      "COS_PRIVATE_BUCKET",
    ]);
    expect(namesOf({ ...valid, COS_PUBLIC_DOMAIN: "https://static.example.com" })).toEqual([
      "COS_PRIVATE_DOMAIN",
    ]);
  });

  it.each(["http://files.example.com", "https://files.example.com/", "files.example.com"])(
    "存储桶域名写成 %s 时拒绝",
    (domain) => {
      expect(namesOf({ ...valid, COS_PRIVATE_DOMAIN: domain })).toEqual(["COS_PRIVATE_DOMAIN"]);
    },
  );

  it("生产环境不能使用存储替身和日志群消息，也不能省略内部接口地址", () => {
    expect(
      namesOf({
        ...production,
        INTERNAL_API_URL: undefined,
        COS_PUBLIC_DOMAIN: valid.COS_PUBLIC_DOMAIN,
        COS_PRIVATE_DOMAIN: valid.COS_PRIVATE_DOMAIN,
        WECOM_WEBHOOK_URL: "log://",
        WECOM_OPS_WEBHOOK_URL: valid.WECOM_WEBHOOK_URL,
      }).sort(),
    ).toEqual([
      "COS_PRIVATE_DOMAIN",
      "COS_PUBLIC_DOMAIN",
      "INTERNAL_API_URL",
      "WECOM_OPS_WEBHOOK_URL",
      "WECOM_WEBHOOK_URL",
    ]);
  });

  it("内部接口地址只能是本机", () => {
    expect(namesOf({ ...valid, INTERNAL_API_URL: "http://example.com" })).toEqual([
      "INTERNAL_API_URL",
    ]);
  });

  describe("每日备份（R6-12）", () => {
    const backup = {
      BACKUP_CERT_FILE: "/etc/liugong/backup.crt",
      BACKUP_COS_SECRET_ID: "backup-id",
      BACKUP_COS_SECRET_KEY: "backup-key",
      BACKUP_COS_REGION: "ap-shanghai",
      BACKUP_COS_BUCKET: "liugong-backup-1250000000",
    };

    it("都不填时网站照常启动，备份命令得到空配置；都填时给出配置", () => {
      expect(getBackupConfig(parseEnv(production))).toBeNull();
      expect(getBackupConfig(parseEnv({ ...production, ...backup }))).toEqual({
        certFile: backup.BACKUP_CERT_FILE,
        secretId: "backup-id",
        secretKey: "backup-key",
        region: "ap-shanghai",
        bucket: "liugong-backup-1250000000",
      });
    });

    it("只填一部分时指出缺的几项", () => {
      expect(namesOf({ ...valid, ...backup, BACKUP_COS_BUCKET: undefined, BACKUP_CERT_FILE: "" }).sort()).toEqual([
        "BACKUP_CERT_FILE",
        "BACKUP_COS_BUCKET",
      ]);
    });

    it("不能与网站共用存储桶；生产环境要放在另一个地域", () => {
      expect(namesOf({ ...valid, ...backup, BACKUP_COS_BUCKET: valid.COS_PRIVATE_BUCKET })).toEqual(["BACKUP_COS_BUCKET"]);
      const sameRegion = { ...backup, BACKUP_COS_REGION: valid.COS_REGION };
      expect(parseEnv({ ...valid, ...sameRegion })).toBeTruthy();
      expect(namesOf({ ...production, ...sameRegion })).toEqual(["BACKUP_COS_REGION"]);
    });
  });

  it("构建阶段只要求数据库连接和加密密钥", () => {
    const { DATABASE_URL, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY } = valid;
    expect(() => parseBuildEnv({ DATABASE_URL, NEXT_SERVER_ACTIONS_ENCRYPTION_KEY })).not.toThrow();
    expect(() => parseBuildEnv({ DATABASE_URL })).toThrow(EnvError);
  });
});
